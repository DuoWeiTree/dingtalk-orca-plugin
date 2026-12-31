// 一个连接从头到尾：收钉钉消息 → 看谁能用 → 合并 → 交给 bot → 取回答 → 发回原会话。每个连接各有一份，互不相干。
// 每一步先存进这个连接自己的文件夹再往下走，所以插件重启、Orca 重开后能接着做；说不准做没做成的，不重做，只告诉对方。
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { inList, isOwner, mayGetFiles } from './access'
import { createBinding, type Offer } from './binding'
import type { Binding } from './config'
import { ApiError, createApi, missing, SORTS } from './dingtalk/api'
import { createMedia, type Got } from './dingtalk/media'
import { readMessage, type Attach, type Incoming } from './dingtalk/message'
import { sendReply } from './dingtalk/reply'
import { sendFile } from './dingtalk/send'
import { runStream, type Live, type Raw } from './dingtalk/stream'
import { LIMIT_MINUTES, type Options } from './fields'
import { createTurns, fallback, type Ask, type TurnsState } from './filter/turns'
import { explain, shownError, type Log } from './log'
import type { Match } from './login'
import { botFolder } from './orca/bots'
import { chatGone, createDesk, isPaused } from './orca/desk'
import { bodyOf, stripClosing, subjectOf, type Part } from './orca/mail'
import { FILES_AT_ONCE, newTag, pickFile, takeFiles } from './outbox'
import { writePrivate } from './store/files'
import { createHistory, type Quote } from './store/history'
import { forLog, inZh, m, t, type Key, type Text } from './text'

/** 收下的一条消息里，交给 bot 时要用的部分。 */
type Kept = { name: string; staffId: string; group: boolean; groupName: string; text: string; attach: Attach[]; robotCode: string; quote: Quote | null; quoteAttach: Attach | null }
/** 要交给 bot 的一件事。queued 还没交；sending 正在交（停在这一步说不准交到没有）；waiting 等回答；answered 答过了，再等等看有没有补充。 */
type Job = { ask: Ask; step: 'queued' | 'sending' | 'waiting' | 'answered'; requestId: string; at: number; replying: number }
export type Stranger = { staffId: string; name: string; at: number }
type Saved = { turns: TurnsState; inbox: [string, Kept][]; jobs: Job[]; chats: [string, string][]; took: string[]; desk: string; lastAt: number; downs: { from: number; to: number }[]; strangers: Stranger[]; fileTag: string; robotCode: string }
/** 给面板看的情况。trouble 是最近一次没做成的事，text 是「哪一句」，界面照现在的语言写。 */
export type LinkStatus = { live: Live; lastAt: number; downs: { from: number; to: number }[]; downSince: number; waiting: number; waitingSince: number; trouble: { text: Text; at: number } | null; code: { code: string; until: number } | null; strangers: Stranger[]; /** 钉钉说的「机器人 ID」，收到过消息才知道。 */ robotCode: string }
type Hooks = Record<string, { webhook: string; expires: number }>
export type LinkOptions = {
  binding: Binding; clientSecret: string; dir: string; options: Options; botName: string; log: Log
  /** 临时回复地址放机密存储，不写文件。 */
  hooks: { read(): Promise<string | null>; keep(v: string): Promise<void> }
  onChange(): void
  /** 认出了主人，或者第一次知道主人叫什么。null 是原来记的不是主人。was 是原来记的人员编号，没有就是空的。 */
  onOwner(owner: Binding['owner'], was: string): void
  /** 主人还没核对过时问：这个人是不是登录着这台电脑钉钉的人。 */
  whois(corpId: string, staffId: string, careful: boolean): Promise<Match>
  /** 交信时 Orca 说这个 bot 暂停了。 */
  onPaused(): void
  /** 主人的名字还是占位的那个。 */
  unnamed(name: string): boolean
  /** 要往钉钉说这句话了。主人在收本人的事件时，好认出这是本机机器人说的。 */
  saying(text: string): void
  /** Orca 刚打开时，标签页可能还没恢复好：这么久以内不急着说它不在了。测试里改短。 */
  settleMs?: number
}
const DAY = 86400000, MINUTE = 60000, PAUSED_EVERY = 10 * MINUTE
/** 自动发到钉钉的是哪一种话。最近问题里要说「哪一句没发回去」，日志里也写。字在文字表里（link.what.*）。 */
type What = 'answer' | 'bound' | 'fixed' | 'wait' | 'again' | 'failed' | 'paused' | 'files' | 'half'
/** 消息编号很长，日志里只写尾巴。 */
const tail = (id: string): string => forLog(`消息 …${id.slice(-6)}`)
const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
export type Link = ReturnType<typeof createLink>

export function createLink(o: LinkOptions) {
  const SETTLE = o.settleMs ?? 30000
  let b = o.binding, options = o.options, botName = o.botName, halted = false, dead = false, desk = '', lastAt = 0, downSince = 0, pollTimer: NodeJS.Timeout | undefined, turnTimer: NodeJS.Timeout | undefined, lastLook = 0, inboxFails = 0, fileTag = newTag(), robotCode = '', skip: (() => void) | null = null, fileTrouble = false
  const log: Log = { ...o.log, say: (s) => o.log.say(`「${botName}」${s}`) }, file = path.join(o.dir, 'state.json'), startedAt = Date.now(), halt = new AbortController()
  mkdirSync(o.dir, { recursive: true, mode: 0o700 })
  let live: Live = { state: 'connecting', why: '', since: startedAt }, trouble: LinkStatus['trouble'] = null, code: LinkStatus['code'] = null, hooks: Hooks = {}, jobs: Job[] = [], downs: Saved['downs'] = [], strangers: Stranger[] = []
  const inbox = new Map<string, Kept>(), chats = new Map<string, string>(), took = new Set<string>(), binder = createBinding(), gave = new Map<string, number[]>(), told = new Map<string, number>()
  const history = createHistory(path.join(o.dir, 'messages.jsonl'), () => options.keepDays, log)
  const api = createApi({ apiBase: options.apiBase, clientId: b.robot!.clientId, clientSecret: o.clientSecret, log })
  const media = createMedia({ api, clientId: b.robot!.clientId, dir: path.join(o.dir, 'files'), maxBytes: () => options.maxFileMB * 1048576, log })
  const names = (): string[] => [b.robot?.name, botName].filter((x): x is string => !!x)
  const turns = createTurns({ quietMs: options.quietSeconds * 1000, holdMs: options.holdSeconds * 1000, names: names() }, (s) => log.say(s), (x, why) => log.say(`不处理一条消息：${why}（${x.senderName}，${x.text.length} 字）`))
  const orca = createDesk({ log, cli: () => options.orcaCli, bot: () => ({ id: b.bot!.id, name: botName }) })
  /** 别处来的字放进给面板的那一句以前：打码、截短。 */
  const short = (s: string): string => log.mask(s).slice(0, 200)
  /** 没做成的事：日志里写中文，面板上照界面语言说。出错的细节（别处来的字）先打码、截短，再放进给面板的那一句。 */
  const wrong = (k: Key, p: Record<string, unknown> = {}): void => {
    log.say(`没做成：${inZh(m(k, p))}`)
    trouble = { text: m(k, Object.fromEntries(Object.entries(p).map(([n, v]) => [n, typeof v === 'string' ? short(v) : v]))), at: Date.now() }; fileTrouble = false; o.onChange()
  }
  /** 后来又做成了，上次没做成的就算过去了。文件的事要等文件发成才算。 */
  const well = (sentFile: boolean): void => { if (trouble && (sentFile || !fileTrouble)) trouble = null }

  function save(): void {
    if (dead) return
    const need = new Set([...turns.ids(), ...jobs.flatMap((j) => j.ask.open)]); for (const id of inbox.keys()) if (!need.has(id)) { inbox.delete(id); files.delete(id) }
    const s: Saved = { turns: turns.save(), inbox: [...inbox], jobs, chats: [...chats].slice(-500), took: [...took].slice(-500), desk, lastAt, downs, strangers, fileTag, robotCode }
    try { writePrivate(file, JSON.stringify(s)) } catch (e) { wrong('link.wrong.save', { why: shownError(e, short) }) }
  }
  function load(): void {
    if (!existsSync(file)) return
    try {
      const s = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>
      turns.load(s.turns ?? {}); for (const [k, v] of s.inbox ?? []) inbox.set(k, v); for (const [k, v] of s.chats ?? []) chats.set(k, v); for (const x of s.took ?? []) took.add(x)
      jobs = s.jobs ?? []; desk = s.desk ?? ''; lastAt = s.lastAt ?? 0; downs = s.downs ?? []; strangers = s.strangers ?? []; fileTag = s.fileTag ?? fileTag; robotCode = s.robotCode ?? ''; log.hideId(robotCode)
    } catch (e) { log.say(`上次的进度读不出来，从头开始：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) } // 语法错误的原文会带出消息内容，不照抄
  }

  // ---------- 回复地址 ----------
  let hookLine: Promise<unknown> = Promise.resolve()
  function keepHook(conv: string, webhook: string, expires: number): void {
    if (!webhook) return
    const { [conv]: _old, ...rest } = hooks; hooks = Object.fromEntries([...Object.entries(rest).filter(([, h]) => !h.expires || h.expires > Date.now()).slice(-29), [conv, { webhook, expires }]])
    hookLine = hookLine.then(() => (dead ? undefined : o.hooks.keep(JSON.stringify(hooks)))).catch((e: unknown) => log.say(`回复地址没存进机密存储，插件重启后这几句会回不了：${explain(e)}`))
  }
  // ---------- 排队：同一个会话里按先后来，不同会话互不等 ----------
  const lanes = new Map<string, Promise<void>>()
  function lane(key: string, job: () => Promise<void>): void {
    const p = (lanes.get(key) ?? Promise.resolve()).then(job).catch((e: unknown) => { log.say(`${(e as Error).stack ?? ''}`); wrong('link.wrong.handle', { why: explain(e) }) }).finally(() => { if (lanes.get(key) === p) lanes.delete(key) }); lanes.set(key, p)
  }
  type To = { conv: string; group: boolean; staffId: string }
  /** 发回钉钉。没发成就记下来，绝不悄悄丢掉。 */
  async function reply(to: To, text: string, what: What = 'answer', no = ''): Promise<boolean> {
    const h = hooks[to.conv], t0 = Date.now(), w = m(('link.what.' + what) as Key)
    if (!h) { wrong('link.wrong.noHook', { what: w }); return false }
    o.saying(text); const s = await sendReply({ ...h, atStaffId: to.group ? to.staffId : '' }, text, options.apiBase, log, (part, sent) => history.add({ dir: 'out', conv: to.conv, text: part, at: sent.at, start: sent.start, ...(sent.key && { key: sent.key }), ...(sent.id && { id: sent.id }) }))
    if (!s.ok) { if (no) log.say(`${no}没发成`); wrong(s.unsure ? 'link.wrong.notSentUnsure' : 'link.wrong.notSent', { what: w, why: s.why }); return false }
    log.say(`${no}${inZh(w)}发回钉钉了：${text.length} 字，${Date.now() - t0}ms`); return true
  }
  /** 把 bot 要发的文件逐个检查、上传、发出去。返回没发成的，一句一个，要照实告诉对方。 */
  async function deliver(j: Job, to: To, asked: string[]): Promise<string[]> {
    const a = no(j.ask), k = inbox.get(j.ask.open.at(-1) ?? ''), who = forLog(`${j.ask.senderName}（${isOwner(b, to.staffId) ? '主人' : mayGetFiles(b, to.staffId) ? '名单里的人' : '不能收文件的人'}）`), where = forLog(to.group ? '群里' : '单聊'), bad: string[] = []
    /** 钉钉或 Orca 那头出的错，面板上也要说；bot 要发不该发的，记日志、告诉对方就够了。why 是告诉对方的原因，照现在的语言写；detail 只进日志。 */
    const miss = (file: string, name: string, why: Text, detail: string): void => { log.say(`${a}文件没发成：${who}要的，${file}，${where}，${detail}`); bad.push(t('link.file.missed', { name, why })) }
    if (!mayGetFiles(b, to.staffId)) { for (const f of asked) miss(f, path.basename(f), m('link.file.textOnly'), forLog('按设置不发给这个人')); return bad }
    const home = await botFolder(options.orcaCli, { id: b.bot!.id, name: botName }, log)
    if (!home.ok) { for (const f of asked) miss(f, path.basename(f), m('link.file.noFolder'), inZh(home.why)); wrong('link.wrong.noFolder', { why: home.why }); fileTrouble = true; return bad }
    for (const [i, f] of asked.entries()) {
      const t0 = Date.now(); if (i >= FILES_AT_ONCE) { miss(f, path.basename(f), m('link.file.tooMany', { n: FILES_AT_ONCE }), forLog('超过一次能发的个数')); continue }
      let size = '', rel = f, name = path.basename(f)
      try {
        const p = await pickFile(home.dir, f); rel = p.rel || f; name = p.name; if (!p.ok) { miss(rel, name, p.why, forLog(`没有交给钉钉：${inZh(p.why)}`)); continue }
        size = forLog(`${p.data.length} 字节`); const key = await sendFile({ api, uploadBase: options.scanBase, clientId: b.robot!.clientId, log }, { ...to, robotCode: k?.robotCode ?? '' }, p)
        history.add({ dir: 'out', conv: to.conv, text: t(p.image ? 'dt.msg.imageNamed' : 'dt.msg.file', { name }), at: Date.now(), start: t0, ...(key && { key }), files: [{ label: m('dt.label.file', { name }), file: path.join(home.dir, rel) }] })
        log.say(`${a}文件发成了：${who}要的，${rel}，${size}，发到${where}，${Date.now() - t0}ms`)
      } catch (e) {
        const x = e instanceof ApiError ? e : new ApiError('', m('link.file.own'), {}, e), sort = x.more.sort ?? 'other', need = missing(x.more.said ?? ''), short: Text = typeof x.short === 'string' ? x.short.replace(/[。.]$/, '') : x.short
        miss(rel, name, sort === 'norights' ? m('link.file.noRights') : sort === 'unsure' ? m('link.file.unsure', { why: x.short }) : short, forLog(`${size && size + '，'}${Date.now() - t0}ms，原因分类：${SORTS[sort]}，错误码 ${x.more.code ?? '没有'}，钉钉说：${x.more.said || inZh(x.short)}；${explain(e)}`))
        if (sort === 'norights') wrong('link.wrong.fileRights', { need: need ? m('link.wrong.fileRights.named', { name: log.mask(need) }) : m('link.wrong.fileRights.any'), code: x.more.code ?? m('link.none') })
        else wrong(x.more.code ? 'link.wrong.fileCode' : 'link.wrong.file', { sort: m(('link.sort.' + sort) as Key), why: x.short, code: x.more.code })
        fileTrouble = true
      }
    }
    return bad
  }
  const say = (to: To, text: string, what: What): void => lane(`out:${to.conv}`, async () => { await reply(to, text, what) })

  // ---------- 收 ----------
  function onMessage(d: Raw): void {
    const msg = readMessage(d); if (typeof msg === 'string') { log.say(`收到一条认不出的消息：${msg}，类型 ${String(d.msgtype)}`); return }
    log.hideId(msg.sender.staffId); log.hideId(msg.sender.key); lastAt = Date.now(); if (msg.robotCode && msg.robotCode !== robotCode) { robotCode = msg.robotCode; log.hideId(robotCode); save() }
    const to: To = { conv: msg.conversationId, group: msg.isGroup, staffId: msg.sender.staffId }
    log.say(`收到${tail(msg.id)}，${msg.isGroup ? '群里' : '单聊'}消息：${msg.sender.name}（${!b.owner ? '还没认出主人' : isOwner(b, msg.sender.staffId) ? '主人' : inList(b, msg.sender.staffId) ? '名单里的人' : '别人'}），类型 ${String(d.msgtype)}，${msg.text.length} 字，附件 ${msg.attach.length}，${msg.quote ? '有引用，' : ''}路上 ${Date.now() - msg.at}ms`)
    if (turns.seen(msg.id)) { log.say(`${tail(msg.id)}收过了，不再处理`); return }
    const ask = !msg.isGroup && !b.owner?.sure
    if (b.owner && !asking && !ask) { take(msg, to); return }
    if (!b.owner && isCode(msg, to)) return
    asking++; asked = asked.then(async () => { if (ask && !b.owner?.sure) await recognize(msg) }).catch((e: unknown) => { log.say(`认主人时出错：${explain(e)}`) }).then(() => { asking--; if (halted) log.say(`${tail(msg.id)}还没处理就停下了`); else take(msg, to) }) // 查的时候又来的话排在后面，次序不乱
  }
  let asking = 0, asked: Promise<void> = Promise.resolve()
  let vague = ''
  /** 主人还没核对过：拿私聊的人和这台电脑的钉钉登录对。对上了就是主人，以后不再对；原来记的主人是同一家公司的别人，就不再当主人；分不出的，原来怎样还怎样。 */
  async function recognize(msg: Incoming): Promise<void> {
    log.hideId(msg.sender.corpId); const was = b.owner?.staffId ?? '', known = !!was && was === msg.sender.staffId, r = await o.whois(msg.sender.corpId, msg.sender.staffId, known), why = inZh(r.why); if (halted || b.owner?.sure || (b.owner?.staffId ?? '') !== was) return
    if (r.is === 'me') {
      binder.cancel(); code = null; b = { ...b, owner: { staffId: msg.sender.staffId, name: msg.sender.name || t('dt.noName'), boundAt: new Date().toISOString(), sure: true } }; log.say(`${why}，${known ? '原来记的主人没错' : was ? '认出主人，换掉原来记的那个人' : '认出主人'}`); o.onOwner(b.owner, was)
    } else if (known && r.is === 'other') { b = { ...b, owner: null }; log.say(`原来记的主人不是用这台电脑的人（${why}），不再当主人，按同事对待`); o.onOwner(null, was) }
    else if (!was) log.say(`${why}，不当主人`)
    else if (known && vague !== why) { vague = why; log.say(`原来记的主人，这次核对不了（${why}），先照旧`) }
  }
  function take(msg: Incoming, to: To): void {
    const mine = isOwner(b, msg.sender.staffId)
    if (mine && o.unnamed(b.owner!.name) && msg.sender.name) { b = { ...b, owner: { ...b.owner!, name: msg.sender.name } }; o.onOwner(b.owner, b.owner!.staffId) }
    if (!mine && !inList(b, msg.sender.staffId)) visitor(msg)
    keepHook(msg.conversationId, msg.webhook, msg.expires)
    const quote = msg.quote && history.find(msg.quote, msg.conversationId); if (quote) log.say(`引用的原文${quote.found ? '找到了' : '没找到'}：${inZh(quote.how)}`)
    if (!msg.isGroup || msg.mentionsMe) history.add({ dir: 'in', id: msg.id, conv: msg.conversationId, at: msg.at, who: msg.sender.name, text: msg.text })
    inbox.set(msg.id, { name: msg.sender.name, staffId: msg.sender.staffId, group: msg.isGroup, groupName: msg.groupName, text: msg.text, attach: msg.attach, robotCode: msg.robotCode, quote, quoteAttach: quote && !quote.files.length ? msg.quote!.attach ?? null : null })
    give(turns.push({ id: msg.id, conversationId: msg.conversationId, isGroup: msg.isGroup, mentionsMe: msg.mentionsMe, text: msg.text, hasMedia: msg.hasMedia, senderKey: msg.sender.key, senderName: msg.sender.name, quoted: !!msg.quote }, Date.now()))
    if (inbox.has(msg.id)) void fetched(msg.id) // 先下载着，交的时候就不用等
    o.onChange()
  }
  function isCode(msg: Incoming, to: To): boolean {
    const r: Offer = binder.offer({ text: msg.text, isGroup: msg.isGroup, staffId: msg.sender.staffId, name: msg.sender.name })
    if (r.kind === 'ignored' && !/^\s*(?:绑定|bind-)/i.test(msg.text)) return false // 口令的开头两种语言都认
    keepHook(msg.conversationId, msg.webhook, msg.expires)
    if (r.kind === 'ignored') { log.say(`认主人的口令没对上：${inZh(r.why)}`); if (!msg.isGroup) say(to, t('link.bind.failed', { why: r.why }), 'bound'); return true }
    code = null; b = { ...b, owner: r.owner }; log.say('口令对上了，认出主人'); o.onOwner(r.owner, ''); say(to, t('link.bind.done'), 'bound'); return true
  }
  /** 记下来找过它、还不在名单里的人，面板上好加进名单。只记是谁，不记说了什么。 */
  function visitor(msg: Incoming): void { if (msg.sender.staffId) strangers = [{ staffId: msg.sender.staffId, name: msg.sender.name, at: Date.now() }, ...strangers.filter((x) => x.staffId !== msg.sender.staffId)].slice(0, 20) }
  // ---------- 附件 ----------
  const files = new Map<string, Promise<Part>>()
  function fetched(id: string): Promise<Part> {
    const k = inbox.get(id); if (!k) return Promise.resolve({ text: t('link.gone'), quotes: [], files: [] })
    const had = files.get(id); if (had) return had
    const p = (async (): Promise<Part> => {
      const get = (a: Attach): Promise<Got> => media.get(a, k.robotCode, id), [mine, quoted] = await Promise.all([Promise.all(k.attach.map(get)), k.quoteAttach ? get(k.quoteAttach) : null])
      if (mine.length) history.addFiles(id, mine)
      return { text: k.text, files: mine, quotes: k.quote ? [{ ...k.quote, files: quoted ? [quoted] : k.quote.files }] : [] }
    })()
    files.set(id, p); return p
  }

  // ---------- 交给 bot ----------
  /** 日志里用同一个「第几件」把交出、回答、发回串起来，再往前靠消息尾号对上。 */
  const no = (a: Ask): string => forLog(`第 ${a.seq} 件：`)
  const toOf = (a: Ask): To => { const k = inbox.get(a.open.at(-1) ?? ''); return { conv: a.conversationId, group: a.isGroup, staffId: k?.staffId ?? '' } }
  const brief = (a: Ask): string => { const s = [...a.open.map((id) => inbox.get(id)?.text ?? '').join(' ').replace(/\s+/g, ' ').trim()]; return s.length > 30 ? s.slice(0, 29).join('') + '…' : s.join('') || t('link.late.last') }
  const drop = (j: Job): void => { jobs = jobs.filter((x) => x !== j) }
  function give(asks: Ask[]): void {
    for (const ask of asks) {
      log.say(no(ask) + (ask.type === 'nomore' ? `等了 ${options.holdSeconds} 秒没有下文，提醒 bot 按现有的话回答` : `${ask.reason}，${ask.ids.length} 条合成一件事，等了 ${(ask.waitedMs / 1000).toFixed(1)} 秒（${ask.ids.map(tail).join('、')}）`))
      const now = Date.now(), recent = (gave.get(ask.conversationId) ?? []).filter((t) => now - t < LIMIT_MINUTES * MINUTE), to = toOf(ask)
      if (recent.length >= options.askLimit) {
        log.say(`${no(ask)}这个会话 ${LIMIT_MINUTES} 分钟里已经交了 ${recent.length} 次，到上限了，这次不交`)
        const key = `limit:${ask.conversationId}`; if (ask.type === 'nomore') say(to, fallback(), 'fixed'); else if (now - (told.get(key) ?? 0) > MINUTE) { told.set(key, now); say(to, t('link.say.tooMany'), 'wait') }
        continue
      }
      gave.set(ask.conversationId, [...recent, now]); const j: Job = { ask, step: 'queued', requestId: '', at: now, replying: 0 }; jobs.push(j); lane(`in:${ask.conversationId}`, () => handed(j))
    }
    save(); arm()
  }
  function arm(): void {
    clearTimeout(turnTimer); const next = turns.nextAt(); if (next === null || halted) return
    turnTimer = setTimeout(() => { try { give(turns.tick(Date.now())) } catch (e) { wrong('link.wrong.merge', { why: shownError(e, short) }); clearTimeout(turnTimer); turnTimer = setTimeout(arm, 5000) } }, Math.max(20, next - Date.now()))
  }
  let opening: Promise<{ ok: true; value: string } | { ok: false; why: Text }> | null = null
  /** 拿到能用的收发台，没有就开一个。 */
  const ready = (): NonNullable<typeof opening> => (opening ??= (async () => {
    if (desk) {
      let on = await orca.alive(desk)
      while (on === false && Date.now() - startedAt < SETTLE && !halted) { await wait(3000); on = await orca.alive(desk) } // Orca 刚打开时，标签页可能还没恢复好
      if (on !== false) return { ok: true as const, value: desk }
      lost()
    }
    const r = await orca.open(); if (!r.ok) return { ok: false as const, why: m('link.wrong.noDesk', { why: typeof r.why === 'string' ? log.mask(r.why).slice(0, 200) : r.why }) }
    desk = r.value; save(); return { ok: true as const, value: desk }
  })().finally(() => { opening = null }))
  /** 收发台被关了：正在等的那些，回答再也收不到，照实告诉对方。 */
  function lost(): void {
    const stuck = jobs.filter((j) => j.step === 'waiting'); log.say(`收发台不在了，可能被关掉了。${stuck.length} 件正在等回答的收不到了`)
    desk = ''; jobs = jobs.filter((j) => j.step === 'queued' || j.step === 'sending'); for (const j of stuck) say(toOf(j.ask), t('link.say.sorry'), 'again')
    if (stuck.length) wrong('link.wrong.deskClosed'); save()
  }
  async function hand(j: Job): Promise<void> {
    if (halted || !jobs.includes(j)) return // 停下了：还没交，下次启动接着交
    const a = j.ask, conv = a.conversationId, first = inbox.get(a.open.at(-1) ?? ''), to = toOf(a), parts = await Promise.all(a.open.map(fetched))
    const fail = (why: Text, sure: boolean): void => { drop(j); log.say(`${no(a)}没交成`); wrong(sure ? 'link.wrong.notHanded' : 'link.wrong.notHandedUnsure', { why }); say(to, t(sure ? 'link.say.sorry' : 'link.say.unsure'), 'failed'); save() }
    const letter = { name: a.senderName, staffId: to.staffId, isOwner: isOwner(b, to.staffId), group: a.isGroup, groupName: first?.groupName ?? '', parts, text: a.text, follow: a.follow, reminder: a.type === 'nomore', holdSeconds: options.holdSeconds, fileTag: mayGetFiles(b, to.staffId) ? fileTag : '' }
    let at = await ready(); if (halted) return
    if (!at.ok) { fail(at.why, true); return }
    j.step = 'sending'; save()
    const subject = subjectOf(letter), body = bodyOf(letter), t0 = Date.now(); let chat = chats.get(conv) ?? '', r = await orca.send(at.value, chat, subject, body)
    if (!r.ok && chat && chatGone(r)) { log.say(no(a) + '原来的 Orca 聊天已经关了，换一个新聊天再交'); chat = ''; r = await orca.send(at.value, '', subject, body) }
    if (!r.ok && isPaused(r)) { // Orca 直接退回，确定没交到。同一个会话十分钟只说一次
      drop(j); wrong('link.wrong.botPaused'); const key = `paused:${conv}`; if (Date.now() - (told.get(key) ?? 0) > PAUSED_EVERY) { told.set(key, Date.now()); say(to, t('link.say.paused'), 'paused') } else log.say(`${no(a)}十分钟内说过「暂停着」了，不再说`)
      save(); o.onPaused(); return
    }
    if (!r.ok) { fail(r.why, r.none); return }
    if (r.value.chat) chats.set(conv, r.value.chat)
    j.step = 'waiting'; j.requestId = r.value.requestId; j.at = Date.now(); save(); log.say(`${no(a)}交给 bot 了，信号 ${j.requestId}，${chat ? '接着原来的聊天' : '新开一个聊天'}，${Date.now() - t0}ms，等它回答`); o.onChange(); plan(1000)
  }

  /** 交的时候插件自己出了错：不能让它一直占着，也不能没有下文。 */
  async function handed(j: Job): Promise<void> {
    try { await hand(j) } catch (e) { if (jobs.includes(j) && j.step !== 'waiting') { drop(j); say(toOf(j.ask), t(j.step === 'queued' ? 'link.say.sorry' : 'link.say.unsure'), 'failed'); save() } throw e }
  }

  // ---------- 取回答 ----------
  /** 刚交出去问得勤，时间长了就慢慢问。 */
  function gap(): number {
    const now = Date.now(); return Math.min(...jobs.map((j) => { const age = now - j.at; return j.step === 'waiting' ? (age < 3 * MINUTE ? 2000 : age < 30 * MINUTE ? 5000 : 30000) : j.step === 'answered' ? (age < 10 * MINUTE ? 5000 : 30000) : Infinity }))
  }
  function plan(ms = gap()): void { clearTimeout(pollTimer); if (!halted && Number.isFinite(ms)) pollTimer = setTimeout(() => { void poll().catch((e: unknown) => wrong('link.wrong.poll', { why: shownError(e, short) })).finally(() => plan()) }, ms) }
  async function poll(): Promise<void> {
    if (!desk || !jobs.some((j) => j.requestId)) return
    const mine = desk, r = await orca.answers(mine); if (halted || mine !== desk) return
    if (r.ok) { if (inboxFails) { log.say(`取回答恢复了，之前连着 ${inboxFails} 次没取成`); inboxFails = 0 } for (const a of r.value) if (!took.has(a.id)) answered(a) }
    else if (++inboxFails === 5) wrong('link.wrong.inbox', { why: r.why })
    if (Date.now() - lastLook > SETTLE && Date.now() - startedAt > SETTLE) { lastLook = Date.now(); if (await orca.alive(mine) === false && mine === desk) lost() }
    const now = Date.now()
    for (const j of [...jobs]) {
      if (j.step === 'answered' && !j.replying && now - j.at > 60 * MINUTE) { drop(j); save() }
      else if (j.step === 'waiting' && now - j.at > DAY) { drop(j); wrong('link.wrong.dayOld'); save() }
    }
  }
  function answered(a: { id: string; requestId: string; body: string; chat: string }): void {
    const j = jobs.find((x) => x.requestId === a.requestId); if (!j) return
    took.add(a.id); if (a.chat) chats.set(j.ask.conversationId, a.chat)
    const again = j.step === 'answered', s = stripClosing(a.body), v = turns.answer(j.ask, s.text, Date.now()), took1 = forLog(`等了 ${Math.round((Date.now() - j.at) / 1000)} 秒${again ? '，是补充的回答' : ''}`)
    if (s.stripped) log.say('回答里夹着给主人检查用的格式，已去掉')
    j.step = 'answered'; j.at = Date.now(); arm()
    if (v.send === null) { log.say(`${no(j.ask)}bot 没有正式回答（${took1}）：${v.why}`); save(); o.onChange(); return }
    const got = takeFiles(v.send, fileTag), to = toOf(j.ask); log.say(`${no(j.ask)}bot 回答了（${took1}），${got.text.length} 字${got.files.length ? `，要发 ${got.files.length} 个文件` : ''}`); if (got.odd) log.say(`${no(j.ask)}回答里有像发文件的记号，但编号不对或没有单独一行，当普通文字发`)
    const late = got.text && turns.newer(j.ask) ? t('link.late', { said: brief(j.ask) }) : ''; if (late) log.say(`${no(j.ask)}对方又说了别的，回答前面标明是回哪一句`)
    j.replying++; save(); lane(`out:${to.conv}`, async () => { try { const sent = !got.text || await reply(to, late + got.text, 'answer', no(j.ask)), bad = got.files.length ? await deliver(j, to, got.files) : []; if (sent && !bad.length) well(!!got.files.length); if (bad.length) await reply(to, bad.join('\n'), 'files', no(j.ask)) } finally { j.replying--; save(); o.onChange() } })
  }

  // ---------- 起、停 ----------
  function onStatus(s: Live): void {
    if (s.state === 'on') { if (downSince) { downs = [...downs, { from: downSince, to: s.since }].filter((x) => x.to > Date.now() - DAY).slice(-200); downSince = 0; save() } }
    else if (!halted && (s.state === 'down' || s.state === 'off')) downSince ||= s.since
    live = s; o.onChange()
  }
  function resume(): void {
    for (const j of [...jobs]) {
      if (j.replying) { j.replying = 0; wrong('link.wrong.halfSent'); say(toOf(j.ask), t('link.say.half'), 'half') }
      if (j.step === 'queued') { log.say(`${no(j.ask)}上次还没交，接着交`); lane(`in:${j.ask.conversationId}`, () => handed(j)) }
      if (j.step === 'sending') { drop(j); wrong('link.wrong.halfHanded'); say(toOf(j.ask), t('link.say.unsure'), 'failed') }
    }
    if (jobs.some((j) => j.step === 'waiting')) log.say('上次有问题还在等 bot 回答，接着等')
    save(); arm(); plan(1000)
  }
  const tidy = (): void => { try { history.trim(); media.clean(options.keepDays) } catch (e) { log.say(`清理旧消息和附件时出错：${explain(e)}`) } }, tidyTimer = setInterval(tidy, DAY / 4)
  load(); log.say('开始收发')
  const running = (async () => {
    try { hooks = JSON.parse(await o.hooks.read() || '{}') as Hooks } catch (e) { log.say(`上次的回复地址读不出来：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) }
    if (halted) return
    tidy(); resume()
    /** 收消息的程序正常情况下不会自己停。万一出错停了，等一会儿再开，不能就这么算了。 */
    for (let n = 0; !halted; n++) {
      try { await runStream({ apiBase: options.apiBase, clientId: b.robot!.clientId, clientSecret: o.clientSecret, signal: halt.signal, log, onMessage, onStatus, onPause: (f) => { skip = f } }) }
      catch (e) { log.say((e as Error).stack ?? ''); const s = Math.min(300, 10 * 2 ** n); wrong('link.wrong.streamRetry', { s, why: explain(e) }); onStatus({ state: 'off', why: m('link.live.retrying'), since: Date.now() }); await new Promise<void>((r) => { const t = setTimeout(r, s * 1000); halt.signal.addEventListener('abort', () => { clearTimeout(t); r() }) }) }
    }
  })().catch((e: unknown) => { wrong('link.wrong.streamDead', { why: shownError(e, short) }); live = { state: 'off', why: m('link.live.dead'), since: Date.now() }; o.onChange() })
  return {
    status: (): LinkStatus => { const w = jobs.filter((j) => j.step !== 'answered'); return { live, lastAt, downs: downs.filter((x) => x.to > Date.now() - DAY), downSince, waiting: w.length, waitingSince: w.length ? Math.min(...w.map((j) => j.at)) : 0, trouble, code: code && code.until > Date.now() ? code : null, strangers, robotCode } },
    /** 断着的话，不等了，马上再连。 */
    retry(): void { if (skip) { log.say('有人点了重试，马上再连'); skip() } },
    /** 改了范围、设置或 bot 的名字：不用断开，下一条就按新的来。 */
    update(x: { binding: Binding; options: Options; botName: string }): void { b = x.binding; options = x.options; botName = x.botName; turns.tune({ quietMs: options.quietSeconds * 1000, holdMs: options.holdSeconds * 1000, names: names() }); arm() },
    /** 给一个认主人用的一次性口令。 */
    ask(): { code: string; until: number } { code = binder.start(); o.onChange(); return code },
    /** 停下。手上正在交、正在发的，给一点时间做完。 */
    async stop(ms = 8000): Promise<void> {
      halted = true; halt.abort(); clearTimeout(pollTimer); clearTimeout(turnTimer); clearInterval(tidyTimer)
      await Promise.race([Promise.all([...lanes.values(), running, hookLine]), wait(ms)]); save(); dead = true; log.say('停止收发')
    }
  }
}
/** 断开以后收拾：关掉 Orca 里的标签页，删掉消息记录和附件。要先停下再调。 */
export async function clearLeftovers(dir: string, cli: string, log: Log): Promise<void> {
  const file = path.join(dir, 'state.json'); if (!existsSync(dir)) return
  let desk = ''; try { if (existsSync(file)) desk = (JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>).desk ?? '' } catch (e) { log.say(`进度文件读不出来，Orca 里的「钉钉」标签页要手动关：${(e as Error).name}`) }
  if (desk) await createDesk({ log, cli: () => cli, bot: () => ({ id: '', name: '' }) }).close(desk)
  rmSync(dir, { recursive: true, force: true }); log.say('删掉了一个连接的消息记录和附件')
}
