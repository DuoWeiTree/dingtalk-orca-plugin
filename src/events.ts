// 本人的事件：七个开关，打开后只收、只存。不叫醒 bot，不提醒，不回复。
// 收的事交给 dws，一种开一个。它不补断开期间的，聊天由这里去翻记录补。
import { existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'
import { errorOf, how, reason, runDws, type Ran } from './dws'
import { DEFAULTS, type Options } from './fields'
import type { Trouble } from './issues'
import { listen, type Ended, type Listener } from './listen'
import { explain, span, type Log } from './log'
import { others } from './others'
import type { Done, EventRow } from './protocol'
import { clock, MINUTE, offline, plan, SPENT, type Miss } from './retry'
import { beijing, hasInbox, inboxDir, inboxRoot, openInbox, switchOff, type Chore, type Inbox, type Rec } from './store/inbox'
export type Account = { corpId: string; userId: string; name: string; org: string }
export const KINDS = {
  msg: { name: '钉钉消息', keys: ['user_im_message_receive_o2o_all', 'user_im_message_receive_group_all'] }, at: { name: '@我的消息', keys: ['user_im_message_receive_at'] },
  mail: { name: '邮件', keys: ['user_mail_message_created'] }, calendar: { name: '日历', keys: ['user_calendar_event_changed'] },
  stamp: { name: '审批', keys: ['task_created', 'task_finished', 'task_redirected', 'instance_started', 'instance_cc', 'instance_terminated', 'instance_finished'].map((k) => `user_oa_approval_${k}`) },
  todo: { name: '待办', keys: ['create', 'update', 'delete'].map((k) => `user_todo_task_${k}`) }, video: { name: '会议', keys: ['started', 'member_joined', 'ended', 'invited'].map((k) => `user_meeting_${k}`) }
}
export type Kind = keyof typeof KINDS
const ALL = Object.keys(KINDS) as Kind[], CHAT: Kind[] = ['msg', 'at'], kindOf = (key: string): Kind | undefined => ALL.find((k) => KINDS[k].keys.includes(key))
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(KINDS, v)
export const NOTHING: EventRow[] = ALL.map((id) => ({ id, status: 'off', on: false, why: '', lastAt: 0 }))
const TAKEN = '这台电脑上另一个程序已经在收', OFFLINE = '连不上钉钉', AGAIN = '，会自动再试'
/** 断开后往前多翻几分钟：断了不会马上知道。最多补这么多天。 */
const OVERLAP = 3 * MINUTE, FILL_DAYS = 7, DAY = 86400000
/** 收着收着自己退出了，隔多久再开。连续好着 10 分钟就从头算。 */
const DROPS = [1000, MINUTE / 2, 5 * MINUTE, 30 * MINUTE]
/** 没开成。hold：不再自动试，等人点；conflict：等另一个程序停了再开。 */
type Fail = { why: string; hold: boolean; conflict: boolean; clear: number }
/** 一种事件一个。used、tries：自动再试用掉的、一共开了几次；until、base：几点以前不能再试，和当时的原因；halt：断了就别再翻记录。 */
type Lane = { kind: Kind; name: string; run: Listener | null; up: boolean; /** 这一次什么时候连上的，0 是还没连上过。 */ upAt: number; used: number; tries: number; until: number; base: string; drops: number; again: NodeJS.Timeout | undefined; lost: NodeJS.Timeout | undefined; settle: () => void; halt: AbortController }
export function createEvents(o: { /** 个人事件留几天、附件最大多少。设置还没读到就是空的，这时不清理。 */ limits: () => Pick<Options, 'personalDays' | 'maxFileMB'> | null; cli: () => string | null; log: Log; changed: () => void; look: () => void }) {
  const { log } = o, lanes = ALL.map((kind): Lane => ({ kind, name: `收${KINDS[kind].name}`, run: null, up: false, upAt: 0, used: 0, tries: 0, until: 0, base: '', drops: 0, again: undefined, lost: undefined, settle: () => {}, halt: new AbortController() })), laneOf = (k: Kind): Lane => lanes[ALL.indexOf(k)]!
  let who: Account | null = null, box: Inbox | null = null, boxWhy = '', paused = false, dead = false, trimmed = 0
  /** 想开着的；没开成的；点开以后还没有收成过的。试完了还是没开成，开关回到关，下次启动不会自己去开。 */
  const want = new Set<Kind>(), failed = new Map<Kind, Fail>(), asked = new Set<Kind>(), last = new Map<Kind, number>()
  /** 断开期间的聊天还没补上的。 */
  const gaps = new Map<Kind, { tries: number; next: number; why: string }>()
  const profile = (): string[] => ['--profile', `${who!.corpId}:${who!.userId}`], names = (ks: Kind[]): string => ks.map((k) => KINDS[k].name).join('、')
  // 开、关、换账号，一次只做一件
  let line: Promise<unknown> = Promise.resolve()
  const turn = <T>(what: string, job: () => Promise<T>): Promise<T | undefined> => { const p = line.then(job).catch((e: unknown) => { log.say(`${what}时出错：${explain(e)}`); return undefined }); line = p; return p }
  const changed = (): void => { if (!dead) o.changed() }
  const remember = (): void => { box?.set('on', [...want].join(',')) }
  function fail(k: Kind, why: string, x: Partial<Fail> = {}): void {
    if (failed.get(k)?.why !== why) log.say(`「${KINDS[k].name}」没开成：${why}`)
    failed.set(k, { why, hold: false, conflict: false, clear: 0, ...x }); if (x.hold && asked.delete(k)) { want.delete(k); remember() }
  }
  // ---------- 开和关 ----------
  // 一种一个 dws，共用它的一条长连接。合着开的话，有一种开不了，dws 会把刚订好的几种都退掉，还得一起重来。
  async function shut(l: Lane): Promise<void> { clearTimeout(l.again); clearTimeout(l.lost); waiting.delete(l); l.halt.abort(); l.settle(); const r = l.run; l.run = null; l.up = false; await r?.stop() }
  const wanted = (l: Lane): boolean => want.has(l.kind) && !failed.get(l.kind)?.hold && !dead && !paused && !!who && !!box
  function later(l: Lane, at: number): void { clearTimeout(l.again); l.again = setTimeout(() => { void turn('重新开', () => open([l])) }, Math.max(0, at - Date.now())); l.again.unref?.() }
  /** 一种一种来。前一种有了结果（最多等 1.5 秒）再开下一种：网络突然断了，后面的就不去白试。 */
  async function open(ls: Lane[]): Promise<void> {
    ls = ls.filter(wanted); for (const l of ls) await shut(l); const now = Date.now()
    for (const l of ls.filter((x) => x.until > now)) { l.used = SPENT; fail(l.kind, `${l.base}，${clock(l.until)} 会自动再试`); log.say(`${l.name}：dws 说 ${clock(l.until)} 以前别再试，先不开，到点再试 1 次`); later(l, l.until + 1000) }
    ls = ls.filter((l) => l.until <= now); if (!ls.length) return changed()
    if (ls.some((l) => CHAT.includes(l.kind))) {
      let why = ''; try { let p = await others(); if (p.length) { await new Promise((r) => setTimeout(r, 500)); p = await others() } if (p.length) { why = TAKEN; log.say(`有别的程序在收钉钉消息，进程编号 ${p.join('、')}，先不开`) } } catch (e) { why = '没查成有没有别的程序在收，先不开'; log.say(`${why}：${explain(e)}`) } // 自己刚关掉的那个可能还没退干净，所以看到了要再看一次
      if (why) { for (const l of ls.filter((x) => CHAT.includes(x.kind))) fail(l.kind, why, { hold: true, conflict: true }); changed() }
    }
    let off = ''; for (const l of ls.sort((a, b) => Number(a.kind === 'mail') - Number(b.kind === 'mail'))) { // 邮件要先查邮箱，慢，放最后
      if (!wanted(l)) continue; const cli = o.cli(); off ||= cli ? await offline() : '没有 dws'; if (!wanted(l)) continue
      if (!cli || off) { fail(l.kind, cli ? OFFLINE + AGAIN : '这台电脑上没有登录工具'); wait(l, off); continue }
      await start(l, cli)
    }
  }
  async function start(l: Lane, cli: string): Promise<void> {
    let args = KINDS[l.kind].keys; l.tries++; if (l.kind === 'mail') { const email = await mailbox(l, cli); if (!email || !wanted(l)) return changed(); args = [...args, '--email', email] }
    log.say(`${l.name}：开始，第 ${l.tries} 次`); l.upAt = 0; const b = box, settled = new Promise<void>((r) => { l.settle = r })
    const run: Listener = l.run = listen({ cli, args: [...args, ...profile()], log, name: l.name, got: (r) => { if (box === b) got(r) }, link: (x) => { if (l.run === run) link(l, x) }, ended: (e) => { if (l.run === run) ended(l, e) } })
    slow(l); const t = setTimeout(l.settle, 1500); await settled; clearTimeout(t)
  }
  // 没网（或者没有 dws）：这时还没去开，不算一次。隔一会儿看一眼，通了一起开。电脑刚开机时最常见
  const waiting = new Set<Lane>(); let poll: NodeJS.Timeout | undefined, looks = 0, since = 0
  function wait(l: Lane, why: string): void { if (!waiting.size && !since) { since = Date.now(); log.say(`先不开，等能连上再说：${why}`) } waiting.add(l); changed(); if (!poll) again() }
  function again(): void {
    poll = setTimeout(() => { void (async () => {
      const off = o.cli() ? await offline() : '没有 dws'; poll = undefined; if (dead || !waiting.size) { looks = since = 0; return } if (off || paused) return again()
      const ls = [...waiting]; waiting.clear(); log.say(`能连上了，等了 ${span(Date.now() - since)}，看了 ${looks} 次，现在开 ${names(ls.map((l) => l.kind))}`); looks = since = 0; void turn('能连上了再开', () => open(ls))
    })() }, Math.min(30, 5 * 2 ** Math.min(3, looks++)) * 1000); poll.unref?.()
  }
  /** 收哪个邮箱的信。查到了返回地址；没有、或者没查成，记下原因。 */
  async function mailbox(l: Lane, cli: string): Promise<string> {
    const args = ['mail', 'mailbox', 'list', '-f', 'json', ...profile()], stop = quit.signal, r = await cancelable(cli, args, 40000, stop); if (stop.aborted || !wanted(l)) return ''
    try {
      if (r.code !== 0) throw new Error(reason(r)); const all = ((JSON.parse(r.out) as { result?: { emailAccounts?: { email?: string; type?: string }[] } }).result?.emailAccounts ?? []).filter((x) => x.email), one = (all.find((x) => /org/i.test(x.type ?? '')) ?? all[0])?.email ?? ''
      log.hideSecret(one); log.say(`查邮箱：${how(cli, args, r)}，有 ${all.length} 个`); if (!one) fail('mail', '没有钉钉邮箱', { hold: true }); return one
    } catch (e) { log.say(`查邮箱失败：${how(cli, args, r)}，${explain(e)}`); if (/domain\.notFound|不是由钉钉邮箱托管/i.test(r.err + r.out)) fail('mail', '没有钉钉邮箱', { hold: true }); else { const x = errorOf(r); miss(l, { ...x, held: false }, OFFLINE) } return '' }
  }
  function slow(l: Lane): void { clearTimeout(l.lost); l.lost = setTimeout(() => { fail(l.kind, OFFLINE + AGAIN); changed() }, MINUTE); l.lost.unref?.() }
  /** 连上以后断了，由 dws 自己重连，不用重新创建，不算在重试次数里。 */
  function link(l: Lane, x: 'up' | 'down'): void {
    clearTimeout(l.lost); l.up = x === 'up'
    if (l.up) { if (l.tries > 1) log.say(`${l.name}：第 ${l.tries} 次开成了`); l.used = l.tries = l.until = 0; l.upAt = Date.now(); failed.delete(l.kind); asked.delete(l.kind); l.settle(); backIn(l) } else { l.halt.abort(); slow(l) }
    changed()
  }
  /** 监听自己退出了。收着的时候退的，是它的程序没了，隔一会儿重新开；没连上就退的，是没开成。 */
  function ended(l: Lane, e: Ended): void {
    const was = l.upAt > 0; l.run = null; l.up = false; clearTimeout(l.lost); l.halt.abort(); if (e.login) o.look()
    if (was) { if (Date.now() - l.upAt > 10 * MINUTE) l.drops = 0; const s = DROPS[Math.min(DROPS.length - 1, l.drops++)]!; if (l.drops > 1) fail(l.kind, OFFLINE + AGAIN); log.say(`${l.name}：收着的时候退出了，${s / 1000} 秒后重新开，连续第 ${l.drops} 次`); later(l, Date.now() + s) }
    else miss(l, e, e.held ? l.base || '现在还不能再试' : e.login ? '钉钉登录失效了，请重新扫码登录' : e.net || !e.server ? OFFLINE : said(e))
    l.settle(); changed()
  }
  /** 钉钉说的那句话，在错误代号后面。前面是 dws 自己的话，不给人看；没有一个中文的（比如服务器忙），也不给人看，日志里有。 */
  function said(e: Ended): string { const at = e.why.lastIndexOf(`${e.server}:`), t = (at < 0 ? '' : e.why.slice(at + e.server.length + 1)).trim().slice(0, 60); return /[\u4e00-\u9fff]/.test(t) ? t : e.retryable ? OFFLINE : '钉钉不让收' }
  /** 没开成：还试不试听 dws 的。 */
  function miss(l: Lane, m: Miss, why: string): void {
    const now = Date.now(), p = plan(m, l.used, now), wait = Math.max(0, Math.round((m.until - now) / 1000)); l.used = p.used; l.until = m.until; l.base = why
    log.say(`${l.name}：没开成，第 ${l.tries} 次${m.held ? '（dws 先挡下了，没到钉钉）' : ''}，retryable ${m.retryable ?? '没写'}，dws 让等 ${wait ? `${wait} 秒` : '多久没说'}。${p.next ? `${clock(p.next)} 自动再试` : '不再自动试，等人点「重试」'}`)
    if (!p.next) fail(l.kind, why, { hold: true }); else { fail(l.kind, m.held || p.next - now > 3 * MINUTE ? `${why}，${clock(p.next)} 会自动再试` : why + AGAIN); later(l, p.next) }
  }
  // ---------- 收和存 ----------
  let odd = 0, saidOdd = 0
  function got(r: Rec): void {
    const key = String(r.type ?? ''), k = kindOf(key); if (!box || !k) { log.say(`收到一种没要的事件：${key.slice(0, 60)}，没有存`); return }
    try { box.save(r); last.set(k, Date.now()); box.set(`last.${k}`, String(Date.now())); void work(); changed() } catch (e) { odd++; if (Date.now() - saidOdd > MINUTE) { saidOdd = Date.now(); log.say(`有事件没存下来，累计 ${odd} 条，这一条是 ${key}：${explain(e)}`) } }
  }
  // ---------- 补断开期间的聊天 ----------
  /** 连上了：以前收过的，从上次收全的时候起补到现在；第一次开的，从现在算起。 */
  function backIn(l: Lane): void {
    const k = l.kind; l.halt.abort(); l.halt = new AbortController(); if (!box || !CHAT.includes(k)) return
    if (Number(box.get(`done.${k}`))) gaps.set(k, { tries: 0, next: 0, why: '' }); else box.set(`done.${k}`, String(Date.now()))
    void fillAll()
  }
  let filling = false
  async function fillAll(): Promise<void> {
    if (filling) return; filling = true
    try { for (;;) { const x = [...gaps].find(([k, g]) => Date.now() >= g.next && laneOf(k).up); if (!x || dead) return; await fillOne(...x) } } finally { filling = false }
  }
  async function fillOne(k: Kind, g: { tries: number; next: number; why: string }): Promise<void> {
    const b = box!, stop = laneOf(k).halt.signal, me = k === 'at', t0 = Date.now(), done = Number(b.get(`done.${k}`)) || t0, floor = t0 - FILL_DAYS * DAY; let from = Math.max(done - OVERLAP, floor), all = 0, fresh = 0; const begin = from
    if (done < floor) log.say(`「${KINDS[k].name}」停了 ${span(t0 - done)}，只补最近 ${FILL_DAYS} 天`)
    try {
      while (from < t0) { const to = Math.min(from + DAY, t0), n = await page(b, me, from, to, stop); all += n.all; fresh += n.fresh; if (stop.aborted) return; b.set(`done.${k}`, String(to)); from = to }
      if (gaps.get(k) === g) gaps.delete(k); log.say(`补「${KINDS[k].name}」断开期间的：${span(t0 - begin)}里有 ${all} 条，新的 ${fresh} 条，用了 ${Date.now() - t0}ms${g.tries ? `，第 ${g.tries + 1} 次才成` : ''}`); if (g.why) changed()
    } catch (e) { if (stop.aborted) return; const wait = [1, 5, 30][Math.min(2, g.tries++)]!; g.next = Date.now() + wait * MINUTE; g.why = (e as Error).message; log.say(`补「${KINDS[k].name}」断开期间的，没成：${explain(e)}，${wait} 分钟后再试`); changed() }
  }
  /** 翻一段时间的聊天记录。太多、没翻完的，拆成两半再翻。 */
  async function page(b: Inbox, me: boolean, from: number, to: number, stop: AbortSignal): Promise<{ all: number; fresh: number }> {
    const cli = o.cli(); if (!cli || !who || stop.aborted) throw new Error('停下来了')
    const args = me ? ['chat', 'message', 'list-mentions', '--start', `${beijing(from)}+08:00`, '--end', `${beijing(to + 999)}+08:00`, '--limit', '50'] : ['chat', 'message', 'list-all', '--start', beijing(from).replace('T', ' '), '--end', beijing(to + 999).replace('T', ' '), '--limit', '100', '--no-reactions']
    const full = [...args, '--page-all', '--page-limit', '100', '-f', 'json', ...profile()], r = await cancelable(cli, full, 180000, stop); if (stop.aborted) return { all: 0, fresh: 0 }
    if (r.code !== 0) throw new Error(`${how(cli, full, r)}，它说：${reason(r)}`)
    let x: Rec; try { x = JSON.parse(r.out) as Rec } catch { throw new Error(`${how(cli, full, r)}，回应看不懂`) } // 不抄内容
    const n = b.fill(x, me); if ((x.paging as Rec | undefined)?.complete !== false) return n
    if (to - from < 10 * MINUTE) throw new Error(`${how(cli, full, r)}，只翻到一部分：${String((x.paging as Rec).stopReason ?? '')}`)
    const mid = Math.floor((from + to) / 2), p = await page(b, me, from, mid, stop), q = await page(b, me, mid, to, stop); return { all: p.all + q.all, fresh: n.fresh + p.fresh + q.fresh }
  }
  async function cancelable(cli: string, args: string[], ms: number, stop: AbortSignal, cwd?: string): Promise<Ran> { const run = runDws(cli, args, ms, undefined, cwd), kill = (): void => { run.child.kill() }; stop.addEventListener('abort', kill, { once: true }); try { return await run.done } finally { stop.removeEventListener('abort', kill) } }
  // ---------- 再查一次的：邮件正文、日程详情、附件 ----------
  let working = false, quit = new AbortController()
  async function work(): Promise<void> {
    if (working) return; working = true
    try { for (;;) { const b = box, c = !dead && !paused && who && b?.next(); if (!b || !c) return; const cli = o.cli(); if (!cli) return; const stop = quit.signal
      try { await (c.kind === 'file' ? files(b, cli, c, stop) : detail(b, cli, c, stop)); if (stop.aborted) return; b.done(c) }
      catch (e) { if (stop.aborted) return; const what = c.kind === 'file' ? '附件' : c.kind === 'mail' ? '邮件正文' : '日程详情', wait = [1, 5, 30][c.tries]; log.hideId(c.id); if (wait) b.later(c, wait * MINUTE); else b.done(c); log.say(`取${what}没成：${explain(e)}，${wait ? `${wait} 分钟后再试` : '不再试了'}`) }
    } } catch (e) { log.say(`取详情时出错：${explain(e)}`) } finally { working = false }
  }
  async function detail(b: Inbox, cli: string, c: Chore, stop: AbortSignal): Promise<void> {
    const args = [...(c.kind === 'mail' ? ['mail', 'message', 'get', '--email', c.arg, '--id', c.id] : ['calendar', 'event', 'get', '--id', c.id, ...(c.arg ? ['--calendar-id', c.arg] : [])]), '-f', 'json', ...profile()], r = await cancelable(cli, args, 40000, stop)
    if (stop.aborted) return; if (r.code !== 0) throw new Error(`${how(cli, args, r)}，它说：${reason(r)}`); const x = JSON.parse(r.out) as Rec; b.detail(c, x.result ?? x); if (c.tries) log.say(`取${c.kind === 'mail' ? '邮件正文' : '日程详情'}成了，第 ${c.tries + 1} 次才成`)
  }
  async function files(b: Inbox, cli: string, c: Chore, stop: AbortSignal): Promise<void> {
    const cwd = path.join(b.dir, 'coming'); rmSync(cwd, { recursive: true, force: true }); mkdirSync(cwd, { mode: 0o700 })
    try {
      const args = ['chat', '+messages-mget', '--msg-ids', c.id, '--download-resources', '--no-reactions', '--no-threads', '--output-dir', 'got', '-f', 'json', ...profile()], r = await cancelable(cli, args, 600000, stop, cwd); if (stop.aborted) return; if (r.code !== 0) throw new Error(`${how(cli, args, r)}，它说：${reason(r)}`)
      const x = ((JSON.parse(r.out) as Rec).resourceDownloads ?? {}) as { downloads?: { localPath?: string }[]; failures?: { error?: string }[] }, base = realpathSync(cwd) + path.sep; let kept = 0, big = 0
      for (const d of x.downloads ?? []) { const f = realpathSync(path.resolve(cwd, d.localPath ?? '')); if (!f.startsWith(base)) throw new Error('附件放到了别处，没有收'); if (b.keep(c.id, f, (o.limits()?.maxFileMB ?? DEFAULTS.maxFileMB) * 1048576) === 'kept') kept++; else big++ }
      if (x.failures?.length) throw new Error(`${how(cli, args, r)}，${x.failures.length} 个没下载成：${x.failures[0]!.error ?? ''}`); log.say(`取附件：${how(cli, args, r)}，存下 ${kept} 个${big ? `，太大没留 ${big} 个` : ''}${c.tries ? `，第 ${c.tries + 1} 次才成` : ''}`)
    } finally { rmSync(cwd, { recursive: true, force: true }) }
  }
  // ---------- 账号 ----------
  const stopAll = async (): Promise<void> => { clearTimeout(poll); poll = undefined; looks = since = 0; quit.abort(); quit = new AbortController(); await Promise.all(lanes.map(shut)) }
  function trim(): void { const x = o.limits(); if (!x || !box) return; trimmed = Date.now(); box.trim(x.personalDays) }
  async function enter(w: Account): Promise<void> {
    boxWhy = ''; try { box = await openInbox(inboxDir(w.corpId, w.userId), { name: w.name, org: w.org }, log); trim() } catch (e) { boxWhy = `存个人事件的文件打不开：${(e as Error).message}`; log.say(`存个人事件的文件打不开：${explain(e)}`); throw new Error(boxWhy, { cause: e }) }
    for (const k of ALL) { const t = Number(box.get(`last.${k}`)); if (t) last.set(k, t) }
  }
  function drop(): void { box?.close(); box = null; boxWhy = ''; want.clear(); asked.clear(); failed.clear(); gaps.clear(); last.clear(); rival = 0; for (const l of lanes) Object.assign(l, { used: 0, tries: 0, until: 0, base: '', drops: 0 }) }
  /** 半分钟看一次：连着就把「收全到什么时候」往前挪；别的程序停了没有；过期的清掉。 */
  const tick = setInterval(() => {
    if (dead || !box) return
    try { for (const k of CHAT) if (laneOf(k).up && !gaps.has(k)) box.set(`done.${k}`, String(Date.now())); if (Date.now() - trimmed > DAY / 4) trim() } catch (e) { log.say(`个人事件的数据库写不进去：${explain(e)}`) }
    void fillAll(); void work(); void neighbours()
  }, MINUTE / 2); tick.unref?.()
  /** 别的程序：没开成的，看它停了没有；开着的，隔两分钟看有没有后来的，看到了就半分钟看一次，等它停。只提醒，不停自己。 */
  let scanning = false, rival = 0, seen = 0
  async function neighbours(): Promise<void> {
    const stuck = [...failed].filter(([, f]) => f.conflict), up = CHAT.some((k) => laneOf(k).up); if (!up) rival = 0; const due = up && (rival > 0 || Date.now() - seen > 2 * MINUTE - 1000)
    if ((!stuck.length && !due) || scanning || paused) return; scanning = true
    try {
      const p = await others(), n = p.length; if (due) { seen = Date.now(); const was = rival; rival = n ? rival + 1 : 0; if (!was && n) log.say(`正在收的时候，发现别的程序也在收钉钉消息，进程编号 ${p.join('、')}`); if (was && !n) log.say('别的程序不收了'); if (!was !== !rival) changed() }
      let go = false; for (const [k, f] of stuck) { if (n) { f.clear = 0; continue } if (++f.clear < 2) continue; if (failed.get(k) === f) failed.delete(k); go ||= want.has(k) } if (go) { log.say('别的程序不收了，自动打开'); void turn('自动打开', () => open(CHAT.map(laneOf).filter((l) => !l.up))) } if (stuck.length && !n) changed()
    } catch (e) { log.say(`看别的程序还在不在收时出错：${explain(e)}`) } finally { scanning = false }
  }
  const no = (message: string): Done => ({ ok: false, message })
  return {
    rows: (): EventRow[] => ALL.map((id) => { const f = failed.get(id); return { id, on: want.has(id), status: f ? 'failed' : !want.has(id) ? 'off' : laneOf(id).up ? 'on' : 'opening', why: f?.why ?? '', lastAt: last.get(id) ?? 0 } }),
    /** 有没有存过东西，存在哪。 */
    place: (): string => (existsSync(inboxRoot()) ? inboxRoot() : ''),
    active: (): boolean => want.size > 0,
    /** 想开着、却没在收的，和没补上的。刚点就没开成的不算：那一行自己写着。 */
    troubles(): Trouble[] {
      const x = (k: Kind, key: string, badge: string, msg: string, act: Trouble['act']): Trouble => ({ key: `event.${k}${key}`, source: KINDS[k].name, level: badge === '没开成' ? 'danger' : 'warning', badge, msg, act, botId: '', id: '' })
      return [...(boxWhy ? [x('msg', '.file', '没开成', boxWhy, 'events')] : []), ...[...failed].filter(([k]) => want.has(k)).map(([k, f]) => x(k, '', '没开成', f.why === TAKEN ? `${TAKEN}，请关闭后再试。` : f.why, 'events')), ...(rival ? [x(laneOf('msg').up ? 'msg' : 'at', '.rival', '收不全', '这台电脑上另一个程序也在收，两边都可能收不全', '')] : []), ...[...gaps].filter(([, g]) => g.why).map(([k]) => x(k, '.gap', '没补上', '断开期间的消息还没补上，会自动再试', ''))]
    },
    /** 现在登录着的是谁。换了人，先停原来的，再开新的那个人自己的。 */
    account(w: Account | null): void {
      if (dead || (who?.corpId === w?.corpId && who?.userId === w?.userId)) return
      who = w; void turn('换账号', async () => { await stopAll(); drop(); if (dead) return; const now = who; if (now && hasInbox(inboxDir(now.corpId, now.userId))) { await enter(now); for (const k of box!.get('on').split(',')) if (isKind(k)) want.add(k); if (want.size) log.say(`个人事件：上次开着 ${names([...want])}`); changed(); void work(); await open(lanes) } }).then(changed)
    },
    /** 要退出登录了：先停下，等退完再说。返回的函数用来接着收。 */
    async hold(): Promise<() => void> { paused = true; await turn('停下', stopAll); changed(); return () => { paused = false; void turn('接着收', async () => { void work(); await open(lanes) }) } },
    /** 点了一个开关。只管开始，结果看 rows：开着要等钉钉回应，不让界面等。 */
    set(k: Kind, on: boolean): Done {
      if (!who) return no('请先登录钉钉'); const me = who; log.say(`「${KINDS[k].name}」：点了${on ? '打开' : '关闭'}`); failed.delete(k); laneOf(k).used = laneOf(k).drops = 0; if (!on) laneOf(k).tries = 0; if (on) { want.add(k); asked.add(k) } else { want.delete(k); asked.delete(k); gaps.delete(k) }
      void turn(on ? '打开' : '关闭', async () => {
        if (who !== me || dead) return; if (!box) try { await enter(me) } catch (e) { fail(k, (e as Error).message, { hold: true }); return }
        remember(); if (!on && CHAT.includes(k)) box!.set(`done.${k}`, ''); if (on) await open([laneOf(k)]); else await shut(laneOf(k))
      }).then(changed); changed(); return { ok: true, message: '' }
    },
    /** 全部删除时用：开关都关掉；erase 才把收到的也删掉。 */
    async wipe(erase: boolean): Promise<void> { let bad: unknown; await turn('清空个人事件', async () => { await stopAll(); drop(); try { if (erase) rmSync(inboxRoot(), { recursive: true, force: true }); else await switchOff(log) } catch (e) { bad = e } }); changed(); if (bad) throw bad },
    async stop(): Promise<void> { dead = true; clearInterval(tick); await stopAll(); await Promise.race([line, new Promise((r) => setTimeout(r, 1500))]); box?.close(); box = null }
  }
}
