// 本人的事件，登录着的一家公司一份，几家一起管的事在 companies.ts。默认不收；选了副驾驶或者全自动、再选一个 bot 才收：八种都开，每种可以单独关。收到的先存下，再由 pilot.ts 交给 bot。
// 收的事交给 dws，能合在一个里就合：每个要占几十 MB。它不补断开期间的，聊天由这里去翻记录补。
import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'
import { authText, DENIED, dwsForBot, errorOf, how, nativeDws, type Ran, reason, runDws } from './dws'
import type { SendResult, To } from './auto'
import { DEFAULTS, type Options } from './fields'
import type { Trouble } from './issues'
import { listen, type Ended, type Listener } from './listen'
import { NO_SCREEN, screen } from './open'
import { explain, shownError, span, type Log } from './log'
import { createMe } from './me'
import { others } from './others'
import type { Done, EventRow } from './protocol'
import { createPilot } from './pilot'
import type { Chat, Letter } from './same'
import { clock, MINUTE, offline, plan, SPENT, type Miss } from './retry'
import type { Bot } from './orca/bots'
import type { Topic } from './store/find'
import { beijing, hasInbox, inboxDir, openInbox, type Chore, type Inbox, type Msg, type Rec } from './store/inbox'
import { forLog, inZh, list, m, say, t, Told, whyOf, type Key, type Text } from './text'
export type Account = { corpId: string; userId: string; name: string; org: string }
export const KINDS = {
  dm: { name: 'events.kind.dm', keys: ['user_im_message_receive_o2o_all'] }, group: { name: 'events.kind.group', keys: ['user_im_message_receive_group_all'] }, at: { name: 'events.kind.at', keys: ['user_im_message_receive_at'] },
  mail: { name: 'events.kind.mail', keys: ['user_mail_message_created'] }, calendar: { name: 'events.kind.calendar', keys: ['user_calendar_event_changed'] },
  stamp: { name: 'events.kind.stamp', keys: ['task_created', 'task_finished', 'task_redirected', 'instance_started', 'instance_cc', 'instance_terminated', 'instance_finished'].map((k) => `user_oa_approval_${k}`) },
  todo: { name: 'events.kind.todo', keys: ['create', 'update', 'delete'].map((k) => `user_todo_task_${k}`) }, video: { name: 'events.kind.video', keys: ['started', 'member_joined', 'ended', 'invited'].map((k) => `user_meeting_${k}`) }
} satisfies Record<string, { /** 叫什么：文字表里的哪一句。 */ name: Key; keys: string[] }>
export type Kind = keyof typeof KINDS
export const ALL = Object.keys(KINDS) as Kind[]
const CHAT: Kind[] = ['dm', 'group', 'at'], BOTH: Kind[] = ['dm', 'group'], kindOf = (key: string): Kind | undefined => ALL.find((k) => KINDS[k].keys.includes(key))
/** bot 来查的每一类，靠哪个开关收。 */
const FROM: Record<Topic, Kind> = { chats: 'dm', mails: 'mail', schedules: 'calendar', approvals: 'stamp', todos: 'todo', meetings: 'video' }
export const isKind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(KINDS, v)
/** 这一种叫什么。交给界面的是「哪一句」，换语言跟着换；kn 是写成中文的，日志用。 */
export const kindName = (k: Kind): Text => m(KINDS[k].name)
const kn = (k: Kind): string => inZh(kindName(k))
/** 0.3.4 和以前查邮箱时读错了地方，有邮箱也当成没有，开关就退回关了。邮件关着、又从来没开成过、别的有开着的，就当是这样，不算主人关掉的。get 是读那个账号记着的一项。 */
export const misread = (get: (k: string) => string | undefined): boolean => { const k = get('kinds'); return !!k && k !== '-' && !k.split(',').includes('mail') && get('ok.mail') !== '1' && !get('last.mail') }
export const NOTHING: EventRow[] = ALL.map((id) => ({ id, status: 'off', on: false, why: '', lastAt: 0 }))
/** 没开成的原因。都是「哪一句」，到界面上才写成字。retrying：过一会儿自己再试；retryingAt：几点再试。 */
const TAKEN = m('events.why.taken'), OFFLINE = m('events.why.offline'), retrying = (why: Text): Text => m('events.why.again', { why }), retryingAt = (why: Text, at: number): Text => m('events.why.againAt', { why, at: clock(at) })
/** 「最近问题」里的小标签。 */
const BADGES = { idle: 'events.badge.idle', paused: 'events.badge.paused', failed: 'events.badge.failed', partial: 'events.badge.partial', gap: 'events.badge.gap' } satisfies Record<string, Key>
/** 断开后往前多翻几分钟：断了不会马上知道。最多补这么多天。 */
/** 编号没认准时，写给主人看的。 */
const UNSURE = m('events.why.unsure')
const OVERLAP = 3 * MINUTE, FILL_DAYS = 7, DAY = 86400000
/** 收着收着自己退出了，隔多久再开。连续好着 10 分钟就从头算。 */
/** 分开开着的，都稳了多久以后合起来；看到别的监听程序，最多等它多久退干净。 */
const GLUE = 2000, RIVAL_WAIT = 2000
/** 断了以后一直没连回来，而网络一直是通的：满几分钟就把监听关掉、让 dws 的后台也换新，再重新开。第几次等几分钟；用完了就不再重开，dws 自己还在连。连稳 10 分钟就从头算。 */
const STUCK = [5, 15, 30]
/** 重开前等监听自己退订完，最多等几分钟。 */
const PATIENT = 5
/** 隔多久看一次断着的连回来没有。测试里改短。 */
const step = (): number => Number(process.env.DINGTALK_ORCA_STUCK_STEP) || MINUTE
const DROPS = [1000, MINUTE / 2, 5 * MINUTE, 30 * MINUTE]
/** 没开成。hold：不再自动试，等人点；conflict：等另一个程序停了再开。 */
type Fail = { why: Text; hold: boolean; conflict: boolean; clear: number }
/** 一种事件一个。run 可以是几种合用的；alone：合着开没成过，这一次运行里就单独开。used、tries：自动再试用掉的、一共开了几次；until、base：几点以前不能再试，和当时的原因；halt：断了就别再翻记录。 */
type Lane = { kind: Kind; name: string; run: Listener | null; alone: boolean; up: boolean; /** 这一次什么时候连上的，0 是还没连上过。 */ upAt: number; /** 收着的时候断的，从几点断到现在；没断就是 0。 */ outAt: number; used: number; tries: number; until: number; base: Text; drops: number; again: NodeJS.Timeout | undefined; lost: NodeJS.Timeout | undefined; settle: () => void; halt: AbortController }
/** 主动发完一条，隔多久去问它到了哪个会话。 */
const LOCATE = [1500, 6000]
/** 回应里的每个人：员工号、哪家公司、叫什么，不管套了几层。 */
function staff(v: unknown): { userId: string; corpId: string; name: string }[] {
  if (!v || typeof v !== 'object') return []; const r = v as Rec, str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : ''), userId = str(r.userId) || str(r.orgUserId) || str(r.userid)
  return [...(userId ? [{ userId, corpId: str(r.corpId), name: str(r.orgUserName) || str(r.name) || str(r.nick) }] : []), ...Object.values(v).flatMap(staff)]
}
/** 默认：不收。副驾驶：都收，只提醒主人。全自动：都收，bot 自己判断、自己办，回复和找同事说的话由插件用主人的名义发。 */
export type Mode = 'off' | 'copilot' | 'auto'
export const MODE_NAMES = { off: 'mode.off', copilot: 'mode.copilot', auto: 'mode.auto' } satisfies Record<Mode, Key>
/** 这种模式叫什么。mn 是写成中文的，日志用。 */
export const modeName = (x: Mode): Text => m(MODE_NAMES[x])
const mn = (x: Mode): string => inZh(modeName(x))
export const isMode = (v: unknown): v is Mode => typeof v === 'string' && Object.hasOwn(MODE_NAMES, v)
/** 该监听却没在办事的原因。paused：bot 暂停了，事件照收，先攒着；gone：bot 没了，已经停了；choose：从上一版升级来的，还没选过 bot，n 是原来开着几种；auth、denied：钉钉要先授权、公司不让，发不了，事件照收，只提醒。 */
export type Halt = { why: 'paused' | 'gone' | 'choose' | 'auth' | 'denied' | 'self'; mode: Mode; name: string; n: number }
/** 照这个来收：哪种模式、交给哪个 bot。 */
export type Plan = { mode: 'copilot' | 'auto'; bot: { id: string; name: string } }
export type Events = ReturnType<typeof createEvents>
export function createEvents(o: { options: () => Options; /** null 是没有这个 bot，undefined 是没查到列表。 */ bot: (id: string) => Bot | null | undefined; /** 本机连着的机器人叫什么。 */ robots: () => string[]; onPaused: () => void; /** 个人事件留几天、附件最大多少。设置还没读到就是空的，这时不清理。 */ limits: () => Pick<Options, 'personalDays' | 'maxFileMB'> | null; cli: () => string | null; log: Log; changed: () => void; /** 开始或者停下监听了。 */ moved: () => void; look: () => void; /** 登录还能不能用。 */ usable: () => boolean; /** 整台电脑上主人关掉的那几种。 */ shut: () => Kind[]; /** 选的 bot 没了。 */ gone: () => void; /** 「邮箱助手」的一条私聊，几家收到的邮件里有没有同一封。 */ letter: (c: Chat) => { hit: boolean; says: string }; /** 查到一封邮件的标题了。 */ titled: () => void; /** 登录着几家时是这一家的叫法，只有一家就是空的。 */ org: () => string; /** 别家已经存了同一条没有，是的话返回原因。 */ twin: (m: Msg) => string; /** 这件事别家已经提醒过没有，是的话返回是哪家；没有就算这一家提醒的。 */ already: (what: string, at: number) => string; /** 补来的这一条，退出了的哪家已经提醒过；没有就是空的。 */ told: (m: Msg) => string; /** 写给 bot 看的「公司:人」，它用 dws 时照着写。写不了就是空的。 */ profile: () => string; /** bot 找得到 orca-dingtalk 技能没有。 */ skilled: () => boolean }) {
  const { log } = o, lanes = ALL.map((kind): Lane => ({ kind, name: forLog(`收${kn(kind)}`), run: null, alone: false, up: false, upAt: 0, outAt: 0, used: 0, tries: 0, until: 0, base: '', drops: 0, again: undefined, lost: undefined, settle: () => {}, halt: new AbortController() })), laneOf = (k: Kind): Lane => lanes[ALL.indexOf(k)]!
  let who: Account | null = null, box: Inbox | null = null, boxWhy: Text = '', paused = false, dead = false, trimmed = 0
  /** 想开着的；没开成的；点开以后还没有收成过的（all 是进副驾驶时一起开的）。试完了还是没开成，开关回到关，下次启动不会自己去开。 */
  const want = new Set<Kind>(), failed = new Map<Kind, Fail>(), asked = new Map<Kind, 'one' | 'all'>(), last = new Map<Kind, number>()
  /** 断开期间的聊天还没补上的。 */
  const gaps = new Map<Kind, { tries: number; next: number; why: string }>()
  const profile = (): string[] => ['--profile', `${who!.corpId}:${who!.userId}`]
  /** 和自己抢着收的程序。看到的有变化才写日志，免得半分钟一句。 */
  let judged = ''; const rivalsNow = async (): Promise<number[]> => { const x = await others(who ? `${who.corpId}:${who.userId}` : ''); if (x.each !== judged) { judged = x.each; if (x.each) log.say(`这台电脑上收钉钉消息的别的程序：${x.each}`) } return x.pids }
  /** 几种的名字连起来，日志用。 */
  const names = (ks: Kind[]): string => inZh(list(ks.map(kindName)))
  // 开、关、换账号，一次只做一件
  let line: Promise<unknown> = Promise.resolve()
  const turn = <T>(what: string, job: () => Promise<T>): Promise<T | undefined> => { const p = line.then(job).catch((e: unknown) => { log.say(`${what}时出错：${explain(e)}`); return undefined }); line = p; return p }
  const changed = (): void => { if (!dead) o.changed() }
  let mode: Mode = 'off', bot: { id: string; name: string } | null = null
  /** 开着哪几种。切回默认以后也留着，下次进来照旧；「-」是一种都不要。 */
  const remember = (): void => { box?.set('kinds', [...want].join(',') || '-') }
  /** blocked 交出去的是「哪一句」：pilot 写进给 bot 的信时照当时的语言，写日志时用中文。dws：bot 该怎么叫 dws。 */
  const pilot = createPilot({ log, options: o.options, bot: o.bot, robots: o.robots, send, blocked: () => (box?.get('auth') ? authText(box.get('auth')) : box && !box.self() ? UNSURE : ''), changed: () => changed(), onPaused: o.onPaused, gone: o.gone, org: o.org, profile: o.profile, skilled: o.skilled, letter: o.letter, dws: () => dwsForBot(o.cli(), o.options().dwsCli), colleague, whois, locate, me: () => who?.userId ?? '' })
  /** 哪些是主人自己发的。认准了，停着的全自动接着做。 */
  const me = createMe({ log, box: () => box, who: () => who, ask, changed: () => { changed(); pilot.kick() } })
  function fail(k: Kind, why: Text, x: Partial<Fail> = {}): void {
    const was = failed.get(k); if (!was || inZh(was.why) !== inZh(why)) log.say(`「${kn(k)}」没开成：${inZh(why)}`)
    failed.set(k, { why, hold: false, conflict: false, clear: 0, ...x }); const how = asked.get(k); if (x.hold && how && !(x.conflict && how === 'all')) { asked.delete(k); want.delete(k); box?.set('no', [...new Set([...(box.get('no') || '-').split(','), k])].filter(isKind).join(',') || '-'); remember() }
  }
  // ---------- 开和关 ----------
  // 每个 dws 要占几十 MB，所以能合就合，没试过的也先合着开。合着开时有一种开不了，dws 会把刚订好的几种都退掉：它说得出是哪一种，就去掉那一种再合着开；说不出，才退回一种一个，试清楚了再合起来。
  // 邮件要另外带邮箱地址，dws 不让它和别的合着，单独一个。
  async function shut(l: Lane, why: string, patient = false): Promise<void> { clearTimeout(l.again); clearTimeout(l.lost); waiting.delete(l); l.halt.abort(); l.settle(); const r = l.run; l.run = null; l.up = false; if (r && !patient) l.outAt = 0; if (r && !lanes.some((x) => x.run === r)) await r.stop(why, patient) }
  const mates = (l: Lane): Lane[] => (l.run ? lanes.filter((x) => x !== l && x.run === l.run) : [])
  /** 只关一种。和它合着开的那几种，重新合着开一个。先关后开，不能反过来：同一种事件 dws 每次订的编号可能一样，旧的后退，会把新订的也退掉，看着连着却什么都收不到。断开的几秒里，聊天会补。 */
  async function off(l: Lane): Promise<void> { const rest = mates(l); await shut(l, forLog(`关掉「${kn(l.kind)}」`)); if (rest.length) await open(rest, forLog(`关掉「${kn(l.kind)}」，别的重新合着开`)) }
  /** 没被钉钉拒绝过的，才拿来合。 */
  const proven = (k: Kind): boolean => box?.get(`ok.${k}`) !== '0'
  // ---------- 分开开着的合起来 ----------
  /** clumsy：合着开、又说不出是哪一种不行，连着几次了；glueAt：几点以前不再去合。 */
  let gluing: NodeJS.Timeout | undefined, clumsy = 0, glueAt = 0
  const apiece = (): Lane[] => lanes.filter((l) => l.kind !== 'mail' && l.run && l.up && proven(l.kind)), runs = (ls: Lane[]): number => new Set(ls.map((l) => l.run)).size
  function glue(ms = GLUE): void {
    clearTimeout(gluing); if (dead || paused || runs(apiece()) < 2) return
    gluing = setTimeout(() => { if (glueAt > Date.now()) return glue(glueAt - Date.now()); if (lanes.some((l) => l.run && !l.upAt)) return glue(); void turn(forLog('合起来'), async () => {
      const ls = apiece(), n = runs(ls); if (n < 2 || paused) return; log.say(`${names(ls.map((l) => l.kind))}都开成了，分在 ${n} 个监听程序里，合成 1 个，省内存。先关后开，断开的几秒里聊天会补`); for (const l of ls) l.alone = false; await open(ls, forLog('合成一个'))
    }) }, ms); gluing.unref?.()
  }
  const wanted = (l: Lane): boolean => want.has(l.kind) && !failed.get(l.kind)?.hold && !dead && !paused && !!who && !!box
  const due = new Set<Lane>()
  /** 到点再开。差不多同时到点的几种，凑在一起开。 */
  function later(l: Lane, at: number): void { clearTimeout(l.again); l.again = setTimeout(() => { due.add(l); if (due.size === 1) void turn(forLog('重新开'), async () => { await new Promise((r) => setTimeout(r, 50)); const ls = [...due]; due.clear(); await open(ls, forLog('到时候了，重新开')) }) }, Math.max(0, at - Date.now())); l.again.unref?.() }
  /** 一种一种来。前一种有了结果（最多等 1.5 秒）再开下一种：网络突然断了，后面的就不去白试。 */
  async function open(ls: Lane[], why = forLog('重新开')): Promise<void> {
    ls = [...new Set(ls.flatMap((l) => [l, ...mates(l)]))]; for (const l of ls) await shut(l, why); ls = ls.filter(wanted); const now = Date.now()
    for (const l of ls.filter((x) => x.until > now)) { l.used = SPENT; fail(l.kind, retryingAt(l.base, l.until)); log.say(`${l.name}：dws 说 ${clock(l.until)} 以前别再试，先不开，到点再试 1 次`); later(l, l.until + 1000) }
    ls = ls.filter((l) => l.until <= now); if (!ls.length) return changed()
    if (ls.some((l) => CHAT.includes(l.kind))) {
      let why: Text = ''; try { let p = await rivalsNow(); const t0 = Date.now(); while (p.length && !dead && Date.now() - t0 < RIVAL_WAIT) { await new Promise((r) => setTimeout(r, 400)); p = await rivalsNow() } if (!p.length && Date.now() - t0 > 300) log.say(`刚才看到的别的监听程序，${Date.now() - t0}ms 后退干净了，照常开`); if (p.length) { why = TAKEN; log.say(`有别的程序在收钉钉消息，进程编号 ${p.join('、')}，先不开`) } } catch (e) { why = m('events.why.rivalUnknown'); log.say(`${inZh(why)}：${explain(e)}`) } // 自己刚关掉的、或者上一份插件留下的，可能还没退干净，所以看到了要等一等再看
      if (why) { for (const l of ls.filter((x) => CHAT.includes(x.kind))) fail(l.kind, why, { hold: true, conflict: true }); changed() }
    }
    let no = ''; const two = ls.filter((l) => wanted(l) && l.kind !== 'mail' && !l.alone && proven(l.kind)); if (two.length > 1 && o.cli() && !(no = await offline())) { const go = two.filter(wanted), cli = o.cli(); if (cli && go.length > 1) { ls = ls.filter((l) => !go.includes(l)); await start(go, cli) } }
    for (const l of ls.sort((a, b) => Number(a.kind === 'mail') - Number(b.kind === 'mail'))) { // 邮件要先查邮箱，慢，放最后
      if (!wanted(l)) continue; const cli = o.cli(); no ||= cli ? await offline() : forLog('没有 dws'); if (!wanted(l)) continue
      if (!cli || no) { fail(l.kind, cli ? retrying(OFFLINE) : m('events.why.noTool')); wait(l, no); continue }
      await start([l], cli)
    }
  }
  /** 开一个 dws，收这几种。 */
  async function start(ls: Lane[], cli: string): Promise<void> {
    const l = ls[0]!, name = forLog(`收${names(ls.map((x) => x.kind))}`); let args = ls.flatMap((x) => KINDS[x.kind].keys); for (const x of ls) x.tries++; if (l.kind === 'mail') { const which = await mailbox(l, cli); if (!which.length || !wanted(l)) return changed(); args = [...args, ...which] }
    log.say(`${name}：开始，第 ${Math.max(...ls.map((x) => x.tries))} 次${ls.length > 1 ? `，${ls.length} 种合着开` : ''}`); const b = box, settled = new Promise<void>((r) => { for (const x of ls) { x.upAt = 0; x.settle = r } }), mine = (): Lane[] => ls.filter((x) => x.run === run)
    const run: Listener = listen({ cli, one: nativeDws(cli, log), args: [...args, ...profile()], log, name, got: (r) => { if (box === b) got(r) }, link: (x) => { const ys = mine(); if (x === 'up') back(ys, run.bus()); for (const y of ys) link(y, x) }, ended: (e) => { const all = mine(); if (all.length > 1 && !all.some((y) => y.upAt)) apart(all, e); else for (const y of all) ended(y, e) } })
    for (const x of ls) { x.run = run; slow(x) } guard(); const t = setTimeout(l.settle, 1500); await settled; clearTimeout(t)
  }
  /** 合着开没开成：说得出是哪一种，就算那一种没开成。dws 按顺序一种一种建，排在它前面的都建得成，接着合着开；后面的没试到，以前也没开成过的，先一种一个开。不能去掉一种就整批重来：没开通的有几种，前面的就要白建几次。说不出是哪一种，都改成一种一个开。 */
  function apart(ls: Lane[], e: Ended): void {
    const k = e.server ? kindOf(e.why.match(/create subscription for (\w+)/)?.[1] ?? '') : undefined, bad = ls.find((l) => l.kind === k), rest = ls.filter((l) => l !== bad), after = bad ? ls.slice(ls.indexOf(bad) + 1).filter((l) => box?.get(`ok.${l.kind}`) !== '1') : []; if (!bad && !e.net && ++clumsy > 1) glueAt = Date.now() + 30 * MINUTE
    log.say(`合着开没成：${names(ls.map((l) => l.kind))}，${bad ? `不行的是${kn(bad.kind)}，去掉它${after.length ? `。${names(after.map((l) => l.kind))}还没试到，先一种一个开，都定下来再合` : '再合着开'}` : `${e.net ? '没连上钉钉' : '说不出是哪一种不行'}，改成一种一个开${glueAt > Date.now() ? '，半小时后再试着合' : ''}`}`)
    for (const l of ls) { if (!bad || l === bad || after.includes(l)) l.alone = true; if (l === bad) ended(l, e); else { l.run = null; clearTimeout(l.lost); l.settle() } } void turn(forLog('合着开没成，重新开'), () => open(rest))
  }
  // 没网（或者没有 dws）：这时还没去开，不算一次。隔一会儿看一眼，通了一起开。电脑刚开机时最常见
  const waiting = new Set<Lane>(); let poll: NodeJS.Timeout | undefined, looks = 0, since = 0
  function wait(l: Lane, why: string): void { if (!waiting.size && !since) { since = Date.now(); log.say(`先不开，等能连上再说：${why}`) } waiting.add(l); changed(); if (!poll) again() }
  function again(): void {
    poll = setTimeout(() => { void (async () => {
      const off = o.cli() ? await offline() : forLog('没有 dws'); poll = undefined; if (dead || !waiting.size) { looks = since = 0; return } if (off || paused) return again()
      const ls = [...waiting]; waiting.clear(); for (const l of ls) l.alone = false; log.say(`能连上了，等了 ${span(Date.now() - since)}，看了 ${looks} 次，现在开 ${names(ls.map((l) => l.kind))}`); looks = since = 0; void turn(forLog('能连上了再开'), () => open(ls))
    })() }, Math.min(30, 5 * 2 ** Math.min(3, looks++)) * 1000); poll.unref?.()
  }
  /** 回答里有哪些键，给日志看。只写键名，不写内容。 */
  const keysOf = (x: unknown): string => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).slice(0, 20).join(forLog('、')) : '') || forLog('（什么都没有）')
  /** 这个账号没有邮箱，再试也没用：开关回到关，不留在「最近问题」里。 */
  const noMail = (): void => { asked.set('mail', 'one'); fail('mail', m('events.why.noMailbox'), { hold: true }) }
  /** 这个 dws 太旧，不认 --email-uid。记到插件重开为止，免得断了重开时又白试一次。 */
  let oldMail = false
  /** 收哪个邮箱的信，返回给 dws 的参数。按邮箱账号收，发到别名的也收得到；没有账号编号，或者 dws 不认，才按地址收。没有邮箱、或者没查成，返回空的，并记下原因。 */
  async function mailbox(l: Lane, cli: string): Promise<string[]> {
    const args = ['mail', 'mailbox', 'list', '-f', 'json', ...profile()], stop = quit.signal, r = await cancelable(cli, args, 40000, stop); if (stop.aborted || !wanted(l)) return []
    try {
      if (r.code !== 0) throw new Error(reason(r)); const x = JSON.parse(r.out) as Rec, list = x.emailAccounts ?? (x.result as Rec | undefined)?.emailAccounts; if (!Array.isArray(list)) { log.say(`查邮箱没查清：${how(cli, args, r)}，回答里没有邮箱名单，顶层有 ${keysOf(x)}`); miss(l, { ...errorOf(r), held: false }, m('events.why.mailboxUnknown')); return [] } // 真的 dws 放在顶层，外面没有 result
      const all = (list as { email?: string; emailUid?: string; type?: string }[]).filter((y) => y?.email), one = all.find((x) => /org/i.test(x.type ?? '')) ?? all[0], uid = String(one?.emailUid ?? '')
      log.hideSecret(one?.email ?? ''); log.hideSecret(uid); log.say(`查邮箱：${how(cli, args, r)}，有 ${all.length} 个`); if (!one) { noMail(); return [] }
      if (uid && !oldMail) return ['--email-uid', uid]; if (!uid) log.say(`${l.name}：邮箱名单里没有 emailUid，改成按邮箱地址收，发到别名的收不到`); return ['--email', one.email!]
    } catch (e) { log.say(`查邮箱失败：${how(cli, args, r)}，${explain(e)}`); if (/domain\.notFound|不是由钉钉邮箱托管/i.test(r.err + r.out)) noMail(); else { const x = errorOf(r); miss(l, { ...x, held: false }, OFFLINE) } return [] }
  }
  function slow(l: Lane): void { clearTimeout(l.lost); l.lost = setTimeout(() => { fail(l.kind, retrying(OFFLINE)); changed() }, MINUTE); l.lost.unref?.() }
  // ---------- 断了一直连不回来 ----------
  /** calm：网络连着通了几次还没连回来；renewed：重开过几次；oldBus：重开以前是哪个后台。 */
  let watch: NodeJS.Timeout | undefined, calm = 0, renewed = 0, oldBus = 0, netNo = ''
  const cut = (): Lane[] => lanes.filter((l) => l.run && !l.up)
  /** 有断着的，就隔一分钟看一次，直到都连上。 */
  function guard(): void { if (watch || dead) return; watch = setTimeout(() => { void glance().catch((e: unknown) => log.say(`看断着的连回来没有时出错：${explain(e)}`)).finally(() => { watch = undefined; if (cut().length) guard(); else { calm = 0; netNo = '' } }) }, step()); watch.unref?.() }
  async function glance(): Promise<void> {
    if (!cut().length || paused) return; const cli = o.cli(), no = cli ? await offline() : forLog('没有 dws')
    if (!cli || no) { if (!netNo) log.say(`断着的先不重开，网络也不通，等 dws 自己连：${no}`); netNo = no; calm = 0; return } if (netNo) { log.say('网络通了，等 dws 自己连回来'); netNo = '' }
    calm++; if (renewed >= STUCK.length) { if (calm === STUCK[0]) log.say(`重开过 ${renewed} 次还是连不上，不再重开，dws 自己还在连`); return } if (calm < STUCK[renewed]!) return
    calm = 0; await turn(forLog('断了一直连不上，重新开'), () => renew(cli))
  }
  /** dws 的后台现在怎样。它要先问一次钉钉，钉钉没回答就查不成，返回空的。users 是还有几个程序接在上面。 */
  async function bus(cli: string): Promise<{ pid: number; users: number; says: string } | null> {
    const args = ['event', 'status', '-f', 'json', ...profile()], r = await cancelable(cli, args, 40000, quit.signal), e = r.code === 0 ? null : errorOf(r)
    if (e) { log.say(`查 dws 的后台没查成：${how(cli, args, r)}，它说：${e.message}`); if (/load access token|not logged in|未登录/i.test(e.message)) o.look(); return null }
    try { const x = (JSON.parse(r.out) as { bus?: { entry?: Rec; live?: Rec } }).bus, s = x?.live?.source_state as Rec | undefined, users = Array.isArray(x?.live?.consumers) ? new Set((x.live.consumers as Rec[]).map((c) => c.pid)).size : 0, pid = Number((x?.live?.bus as Rec | undefined)?.pid) || 0; return { pid, users, says: forLog(`${how(cli, args, r)}，${pid ? `后台 ${pid}，状态 ${String(s?.state)}，重连过 ${String(s?.reconnect_count)} 次，接着 ${users} 个程序` : '后台已经不在了'}`) } } catch (x) { log.say(`查 dws 的后台没查清：${how(cli, args, r)}，${explain(x)}`); return null }
  }
  /** 关掉监听、让后台换新、再开。只重开监听不够：dws 的后台没人用了还要留 5 分钟，新开的又会接到同一个上面。钉钉没回答就什么都不动：这时候重开，新的也订不成。 */
  async function renew(cli: string): Promise<void> {
    const bad = cut(); if (!bad.length || paused) return; const out = Math.min(...bad.map((l) => l.outAt || Date.now() - STUCK[renewed]! * step())), was = await bus(cli); if (!was || !cut().length) { log.say(was ? '刚好自己连回来了，不重开' : `断了 ${span(Date.now() - out)}，后台的情况没查成，先不重开，过几分钟再看`); return }
    renewed++; oldBus = was.pid; log.say(`断了 ${span(Date.now() - out)}，网络是通的，dws 一直没连回来，关掉重新开，第 ${renewed} 次，最多 ${STUCK.length} 次。${was.says}`)
    const ls = lanes.filter((l) => l.run), runs = [...new Set(ls.map((l) => l.run!))], t0 = Date.now(), closed = Promise.all(ls.map((l) => shut(l, forLog('断了一直连不上'), true))).then(() => true), again = async (): Promise<void> => {
      const go = ls.filter((l) => wanted(l) && !l.run); if (!go.length) { log.say('等它退完的时候已经不用重开了：停下了，或者已经开着'); return } const now = await bus(cli); if (now?.users) log.say(`还有别的程序接在这个后台上，不去停它。${now.says}`)
      else if (now?.pid) { const args = ['event', 'stop', '--all', '--yes', ...profile()], r = await cancelable(cli, args, 40000, quit.signal); log.say(`让 dws 的后台退出：${how(cli, args, r)}${r.code === 0 ? '' : `，没成，它说：${reason(r)}`}`) }
      await open(go, forLog('断了一直连不上，重新开'))
    }
    const within = async (ms: number): Promise<boolean> => { let t: NodeJS.Timeout | undefined; try { return await Promise.race([closed, new Promise<boolean>((r) => { t = setTimeout(() => r(false), ms); t.unref?.() })]) } finally { clearTimeout(t) } }, done = await within(step())
    if (done) { log.say(`监听都退干净了，${Date.now() - t0}ms`); return again() } log.say(`等了 ${span(step())}，监听还没退完，不强行结束，等它退完再开，最多等 ${span(PATIENT * step())}`)
    void (async () => {
      if (!await within((PATIENT - 1) * step())) { log.say(`等了 ${span(Date.now() - t0)}，监听还没退完，不再等，照平常的关法关掉：输入早就合上了，先请它退（SIGTERM），再不退就强行结束`); const hows = await Promise.all(runs.map((r) => r.stop(forLog('等它退订等太久了')))); log.say(`监听关掉了，一共等了 ${span(Date.now() - t0)}：${[...new Set(hows)].join('、')}`) } else log.say(`监听都退干净了，等了 ${span(Date.now() - t0)}`)
      await turn(forLog('断了一直连不上，重新开'), again)
    })().catch((e: unknown) => log.say(`等监听退完再重开时出错：${explain(e)}`))
  }
  /** 断过又连上了：断了多久、补得到补不到，和后台换了没有。 */
  function back(ls: Lane[], pid: number): void {
    if (oldBus && pid) { log.say(pid === oldBus ? `重开以后接的还是原来那个后台 ${pid}` : `重开以后换成了新的后台：${oldBus} 换成 ${pid}`); oldBus = 0 }
    const was = ls.filter((l) => l.outAt), at = Math.min(...was.map((l) => l.outAt)), lost = was.filter((l) => !CHAT.includes(l.kind)); if (was.length) log.say(`${names(was.map((l) => l.kind))}：断了 ${span(Date.now() - at)}，现在恢复了${was.length > lost.length ? '。聊天去翻记录补' : ''}${lost.length ? `。${names(lost.map((l) => l.kind))}在这段时间里的补不到` : ''}`); for (const l of was) l.outAt = 0
  }
  /** 连上以后断了，由 dws 自己重连，不用重新创建，不算在重试次数里。 */
  function link(l: Lane, x: 'up' | 'down'): void {
    if (x === 'down') { l.outAt ||= Date.now(); if (Date.now() - l.upAt > 10 * MINUTE) renewed = 0; guard() } clearTimeout(l.lost); l.up = x === 'up'
    if (l.up) { if (l.tries > 1) log.say(`${l.name}：第 ${l.tries} 次开成了`); l.used = l.tries = l.until = 0; l.upAt = Date.now(); failed.delete(l.kind); asked.delete(l.kind); box?.set(`ok.${l.kind}`, '1'); if (box && !box.get(`from.${l.kind}`)) box.set(`from.${l.kind}`, String(Date.now())); l.settle(); backIn(l); if (mates(l).length) clumsy = glueAt = 0; glue() } else { l.halt.abort(); slow(l) }
    changed()
  }
  /** 监听自己退出了。收着的时候退的，是它的程序没了，隔一会儿重新开；没连上就退的，是没开成。 */
  function ended(l: Lane, e: Ended): void {
    const was = l.upAt > 0; if (was) l.outAt ||= Date.now(); l.run = null; l.up = false; clearTimeout(l.lost); l.halt.abort(); if (e.login) o.look()
    if (!was && l.kind === 'mail' && !oldMail && /unknown flag: --email-uid\b/.test(e.why)) { oldMail = true; log.say(`${l.name}：dws 不认 --email-uid，可能是旧版本，改成按邮箱地址收，发到别名的收不到`); l.settle(); void turn(forLog('改按邮箱地址收'), () => open([l])); return changed() }
    if (was) { if (Date.now() - l.upAt > 10 * MINUTE) l.drops = 0; const s = DROPS[Math.min(DROPS.length - 1, l.drops++)]!; if (l.drops > 1) fail(l.kind, retrying(OFFLINE)); log.say(`${l.name}：收着的时候退出了，${s / 1000} 秒后重新开，连续第 ${l.drops} 次`); later(l, Date.now() + s) }
    else { if (e.server && !e.held && !e.retryable) box?.set(`ok.${l.kind}`, '0'); miss(l, e, e.held ? l.base || m('events.why.notYet') : e.login ? m('events.why.loginExpired') : e.net || !e.server ? OFFLINE : said(e)) }
    l.settle(); changed()
  }
  /** 钉钉说的那句话，在错误代号后面，照它的原话给人看，不跟界面语言走。前面是 dws 自己的话，不给人看；没有一个中文的（比如服务器忙），也不给人看，日志里有。
   * 缺授权的那一句不是钉钉的原话，是 dws.ts 照代号写的，跟着界面语言：用它给人看的那一份（shown）。 */
  function said(e: Ended): Text { if (e.server.startsWith('PAT_')) return e.shown; const at = e.why.lastIndexOf(`${e.server}:`), words = (at < 0 ? '' : e.why.slice(at + e.server.length + 1)).trim().slice(0, 60); return /[\u4e00-\u9fff]/.test(words) ? words : e.retryable ? OFFLINE : m('events.why.refused') }
  /** 没开成：还试不试听 dws 的。 */
  function miss(l: Lane, x: Miss, why: Text): void {
    const now = Date.now(), p = plan(x, l.used, now), wait = Math.max(0, Math.round((x.until - now) / 1000)); l.used = p.used; l.until = x.until; l.base = why
    log.say(`${l.name}：没开成，第 ${l.tries} 次${x.held ? '（dws 先挡下了，没到钉钉）' : ''}，retryable ${x.retryable ?? '没写'}，dws 让等 ${wait ? `${wait} 秒` : '多久没说'}。${p.next ? `${clock(p.next)} 自动再试` : '不再自动试，等人点「重试」'}`)
    if (!p.next) fail(l.kind, why, { hold: true }); else { fail(l.kind, x.held || p.next - now > 3 * MINUTE ? retryingAt(why, p.next) : retrying(why)); later(l, p.next) }
  }
  // ---------- 收和存 ----------
  let odd = 0, saidOdd = 0
  function got(r: Rec): void {
    const key = String(r.type ?? ''), k = kindOf(key); if (k && !want.has(k)) return // 刚关掉的，那个 dws 还没退
    if (!box || !k) { log.say(`收到一种没要的事件：${key.slice(0, 60)}，没有存`); return }
    try { const fresh = box.save(r); last.set(k, Date.now()); box.set(`last.${k}`, String(Date.now())); void work(); if (fresh) pilot.kick(); if (CHAT.includes(k) && !box.self() && r.sender === who?.name) void me.look(); changed() } catch (e) { odd++; if (Date.now() - saidOdd > MINUTE) { saidOdd = Date.now(); log.say(`有事件没存下来，累计 ${odd} 条，这一条是 ${key}：${explain(e)}`) } }
  }
  // ---------- 补断开期间的聊天 ----------
  /** 连上了：以前收过的，从上次收全的时候起补到现在；第一次开的，从现在算起。 */
  function backIn(l: Lane): void {
    const k = l.kind; l.halt.abort(); l.halt = new AbortController(); if (!box || !CHAT.includes(k)) return
    if (Number(box.get(`done.${k}`))) gaps.set(k, { tries: 0, next: 0, why: '' }); else box.set(`done.${k}`, String(Date.now()))
    void fillAll()
  }
  /** 这次补的里面，退出了的哪家提醒过几条。 */
  const heard = new Map<string, number>()
  let filling = false
  async function fillAll(): Promise<void> {
    if (filling) return; filling = true
    try { for (;;) { const x = [...gaps].find(([k, g]) => Date.now() >= g.next && laneOf(k).up); if (!x || dead) return; await fillOne(...x) } } finally { filling = false }
  }
  async function fillOne(k: Kind, g: { tries: number; next: number; why: string }): Promise<void> {
    const ks = k === 'at' ? [k] : BOTH.filter((x) => gaps.has(x) && laneOf(x).up), name = names(ks), want1 = (single: boolean | null): boolean => k === 'at' || single === null || want.has(single ? 'dm' : 'group') // 私聊和群消息是一起翻出来的
    const b = box!, stop = laneOf(k).halt.signal, at = k === 'at', t0 = Date.now(), done = Math.min(...ks.map((x) => Number(b.get(`done.${x}`)) || t0)), floor = t0 - FILL_DAYS * DAY; let from = Math.max(done - OVERLAP, floor), all = 0, fresh = 0; const begin = from; heard.clear()
    if (done < floor) { for (const x of ks) b.set(`from.${x}`, String(floor)); log.say(`「${name}」停了 ${span(t0 - done)}，只补最近 ${FILL_DAYS} 天`) }
    try {
      if (me.due()) await me.look()
      while (from < t0) { const to = Math.min(from + DAY, t0), n = await page(b, at, from, to, stop, want1); all += n.all; fresh += n.fresh; if (stop.aborted) return; for (const x of ks) b.set(`done.${x}`, String(to)); from = to }
      if (gaps.get(k) === g) for (const x of ks) gaps.delete(x); pilot.kick(); log.say(`补「${name}」断开期间的：${span(t0 - begin)}里有 ${all} 条，新的 ${fresh} 条，用了 ${Date.now() - t0}ms${g.tries ? `，第 ${g.tries + 1} 次才成` : ''}`); if (g.why) changed(); for (const [org, n] of heard) log.say(`里面有 ${n} 条，「${org}」退出以前已经提醒过，只存下，不再提醒`)
    } catch (e) { if (stop.aborted) return; const wait = [1, 5, 30][Math.min(2, g.tries++)]!; g.next = Date.now() + wait * MINUTE; g.why = (e as Error).message; log.say(`补「${name}」断开期间的，没成：${explain(e)}，${wait} 分钟后再试`); changed() }
  }
  /** 翻一段时间的聊天记录。太多、没翻完的，拆成两半再翻。 */
  async function page(b: Inbox, me: boolean, from: number, to: number, stop: AbortSignal, want: (single: boolean | null) => boolean): Promise<{ all: number; fresh: number }> {
    const cli = o.cli(); if (!cli || !who || stop.aborted) throw new Error(forLog('停下来了'))
    const args = me ? ['chat', 'message', 'list-mentions', '--start', `${beijing(from)}+08:00`, '--end', `${beijing(to + 999)}+08:00`, '--limit', '50'] : ['chat', 'message', 'list-all', '--start', beijing(from).replace('T', ' '), '--end', beijing(to + 999).replace('T', ' '), '--limit', '100', '--no-reactions']
    const full = [...args, '--page-all', '--page-limit', '100', '-f', 'json', ...profile()], r = await cancelable(cli, full, 180000, stop); if (stop.aborted) return { all: 0, fresh: 0 }
    if (r.code !== 0) throw new Error(forLog(`${how(cli, full, r)}，它说：${reason(r)}`))
    let x: Rec; try { x = JSON.parse(r.out) as Rec } catch { throw new Error(forLog(`${how(cli, full, r)}，回应看不懂`)) } // 不抄内容
    const n = b.fill(x, me, want); if ((x.paging as Rec | undefined)?.complete !== false) return n
    if (to - from < 10 * MINUTE) throw new Error(forLog(`${how(cli, full, r)}，只翻到一部分：${String((x.paging as Rec).stopReason ?? '')}`))
    const mid = Math.floor((from + to) / 2), p = await page(b, me, from, mid, stop, want), q = await page(b, me, mid, to, stop, want); return { all: p.all + q.all, fresh: n.fresh + p.fresh + q.fresh }
  }
  async function cancelable(cli: string, args: string[], ms: number, stop: AbortSignal, cwd?: string, more?: NodeJS.ProcessEnv): Promise<Ran> { const run = runDws(cli, args, ms, undefined, cwd, more), kill = (): void => { run.child.kill() }; stop.addEventListener('abort', kill, { once: true }); try { return await run.done } finally { stop.removeEventListener('abort', kill) } }
  // ---------- 再查一次的：邮件正文、日程详情、附件 ----------
  let working = false, quit = new AbortController()
  async function work(): Promise<void> {
    if (working) return; working = true
    try { for (;;) { const b = box, c = !dead && !paused && who && o.usable() && b?.next(); if (!b || !c) return; const cli = o.cli(); if (!cli) return; const stop = quit.signal
      try { await (c.kind === 'file' ? files : c.kind === 'group' ? group : detail)(b, cli, c, stop); if (stop.aborted) return; b.done(c) }
      catch (e) { if (stop.aborted) return; const what = forLog(c.kind === 'file' ? '附件' : c.kind === 'group' ? '群名' : c.kind === 'mail' ? '邮件正文' : '日程详情'), wait = [1, 5, 30][c.tries]; log.hideId(c.id); if (wait) b.later(c, wait * MINUTE); else { if (c.kind === 'file') b.giveUp(c.id); b.done(c) } log.say(`取${what}没成：${explain(e)}，${wait ? `${wait} 分钟后再试` : '不再试了'}`) }
    } } catch (e) { log.say(`取详情时出错：${explain(e)}`) } finally { working = false }
  }
  async function detail(b: Inbox, cli: string, c: Chore, stop: AbortSignal): Promise<void> {
    if (c.kind === 'mail') log.hideSecret(c.arg); const args = [...(c.kind === 'mail' ? ['mail', 'message', 'get', '--email', c.arg, '--id', c.id] : ['calendar', 'event', 'get', '--id', c.id, ...(c.arg ? ['--calendar-id', c.arg] : [])]), '-f', 'json', ...profile()], r = await cancelable(cli, args, 40000, stop)
    if (stop.aborted) return; if (r.code !== 0) throw new Error(forLog(`${how(cli, args, r)}，它说：${reason(r)}`)); const x = JSON.parse(r.out) as Rec; const titled = b.detail(c, x.result ?? x); if (titled && c.kind === 'mail') o.titled(); if (!titled) log.say(`${c.kind === 'mail' ? '邮件正文' : '日程详情'}查到了，但里面没有标题：${how(cli, args, r)}，顶层有 ${keysOf(x)}`); if (c.tries) log.say(`取${c.kind === 'mail' ? '邮件正文' : '日程详情'}成了，第 ${c.tries + 1} 次才成`)
  }
  /** 送来的群消息里没有群名，不补的话 bot 按群名查不到。 */
  async function group(b: Inbox, cli: string, c: Chore, stop: AbortSignal): Promise<void> {
    const args = ['chat', '+conversation-info', '--group', c.id, '-f', 'json', ...profile()], r = await cancelable(cli, args, 40000, stop); if (stop.aborted) return; if (r.code !== 0) throw new Error(forLog(`${how(cli, args, r)}，它说：${reason(r)}`))
    if (!b.title(c.id, JSON.parse(r.out))) throw new Error(forLog(`${how(cli, args, r)}，回应里没有群名`)); if (c.tries) log.say(`取群名成了，第 ${c.tries + 1} 次才成`)
  }
  async function files(b: Inbox, cli: string, c: Chore, stop: AbortSignal): Promise<void> {
    const cwd = path.join(b.dir, 'coming'); rmSync(cwd, { recursive: true, force: true }); mkdirSync(cwd, { mode: 0o700 })
    try {
      const args = ['chat', '+messages-mget', '--msg-ids', c.id, '--download-resources', '--no-reactions', '--no-threads', '--output-dir', 'got', '-f', 'json', ...profile()], r = await cancelable(cli, args, 600000, stop, cwd); if (stop.aborted) return; if (r.code !== 0) throw new Error(forLog(`${how(cli, args, r)}，它说：${reason(r)}`))
      const x = ((JSON.parse(r.out) as Rec).resourceDownloads ?? {}) as { downloads?: { localPath?: string }[]; failures?: { error?: string }[] }, base = realpathSync(cwd) + path.sep; let kept = 0, big = 0
      for (const d of x.downloads ?? []) { const f = realpathSync(path.resolve(cwd, d.localPath ?? '')); if (!f.startsWith(base)) throw new Error(forLog('附件放到了别处，没有收')); if (b.keep(c.id, f, (o.limits()?.maxFileMB ?? DEFAULTS.maxFileMB) * 1048576) === 'kept') kept++; else big++ }
      const bad = x.failures ?? [], miss = b.miss(c.id, bad), what = forLog(bad.length ? `，${bad.length} 个没下载成${miss.drive ? `（钉盘文件 ${miss.drive} 个，不再试）` : ''}：${bad[0]!.error ?? ''}` : '')
      if (miss.files) throw new Error(forLog(`${how(cli, args, r)}${kept ? `，存下 ${kept} 个` : ''}${what}`)); log.say(`取附件：${how(cli, args, r)}，存下 ${kept} 个${big ? `，太大没留 ${big} 个` : ''}${what}${c.tries ? `，第 ${c.tries + 1} 次才成` : ''}`)
    } finally { rmSync(cwd, { recursive: true, force: true }) }
  }
  // ---------- 用主人的名义发 ----------
  /** 运行一次「发消息」。缺授权时 dws 会自己打开授权网页：平时不告诉它屏幕在哪，免得没人看着的时候弹出来（Linux 上管用，别的系统会弹这一次）；show 是主人刚点的，才告诉它。 */
  async function post(cli: string, where: string, id: string, text: string, key: string, show?: NodeJS.ProcessEnv): Promise<{ r: Ran; e: ReturnType<typeof errorOf> | null; line: string }> {
    const args = ['chat', 'message', 'send', `--${where}=${id}`, `--content=${text}`, '--ai-tag=true', `--idempotency-key=${key}`, '-f', 'json', ...profile()], r = await cancelable(cli, args, 60000, quit.signal, undefined, show ?? NO_SCREEN); return { r, e: r.code === 0 ? null : errorOf(r), line: how(cli, args, r) }
  }
  /** 停着的时候看授权好了没有：往一个不存在的会话发，不会有人收到。还是说要授权，就还停着，dws 会打开授权网页。返回空的就是好了；不是空的，是给主人看的一句。 */
  async function probe(): Promise<Text> {
    const b = box, cli = o.cli(); if (!b || !cli || !who) return cli ? m('events.signInFirst') : m('events.why.noTool')
    const env = await screen(log), seen = process.platform === 'darwin' || process.platform === 'win32' || !!(env.DISPLAY || env.WAYLAND_DISPLAY), { r, e, line } = await post(cli, 'conversation-id', 'orca-check', t('events.probe.text'), `orca-check-${Date.now()}`, env); if (box !== b) return m('events.failed')
    if (r.signal || r.bad || (e && (/network|timeout|connection|dns/i.test(e.kind) || /deadline exceeded|dial tcp|no such host|connection re/i.test(e.message)))) { log.say(`看授权好了没有，没连上：${line}，它说：${e?.message ?? ''}`); return m('events.probe.offline') }
    if (!e?.server.startsWith('PAT_')) { b.set('auth', ''); log.say(`授权好了，全自动接着做：${line}${e ? `，它说：${e.message}` : ''}`); changed(); pilot.kick(); return '' }
    b.set('auth', e.server); log.say(`还是没有授权：${line}，它说：${e.message}`); changed(); return e.server === DENIED ? authText(e.server) : seen ? m('events.probe.inBrowser') : m('events.probe.noScreen')
  }
  /** 重新登录以后，停着的再看一次。out：这一次运行里退出过。 */
  let out = false, retryAt = 0; const recheck = (): void => { if (mode === 'auto' && box?.get('auth')) void probe().catch((x: unknown) => log.say(`看授权好了没有时出错：${explain(x)}`)) }
  /** 用主人的名义发一条。同一个 key 发几次，钉钉那边都只有一条；AI 角标一直带着。内容不进日志。没发成的 why 是给日志看的中文；told 是给人看的那一段：钉钉的原话照原样，插件自己的话跟界面语言走。 */
  async function send(to: To, text: string, key: string): Promise<SendResult> {
    const cli = o.cli(); if (!cli || !who) return { ok: false, sure: false, why: forLog(cli ? '没有登录钉钉' : '这台电脑上没有登录工具'), told: m(cli ? 'events.send.noLogin' : 'events.why.noTool') }
    const b = box, { r, e, line } = await post(cli, to.user ? 'user' : to.single ? 'open-dingtalk-id' : 'conversation-id', to.user || to.id, text, key) // 主动找同事的按通讯录里的 userId 发单聊
    if (e?.server.startsWith('PAT_') && b && box === b) { b.set('auth', e.server); log.say('钉钉要先授权才能发，全自动先停着，只提醒主人'); changed() }
    if (e) return { ok: false, sure: r.code === 3 || (!!e.server && e.retryable !== true), why: forLog(`${line}，它说：${e.message}`), told: typeof e.shown === 'string' ? log.mask(e.shown).slice(0, 80) : e.shown }
    try { const x = JSON.parse(r.out) as Rec; if (x.success === false || x.ok === false) return { ok: false, sure: true, why: forLog(`${line}，说没有发成`), told: m('events.send.refused') }; const task = find(x, 'openTaskId'); if (!task) log.say('发出去了，但回应里没有发送编号'); return { ok: true, task } } catch { return { ok: false, sure: false, why: forLog(`${line}，回应看不懂`), told: m('events.send.unreadable') } }
  }
  /** 这个 userId 在不在本公司的通讯录里：问的是登录的这一家，回应里写着别家公司的不算。全自动主动找同事之前核对用。 */
  async function colleague(userId: string): Promise<{ ok: true; name: string } | { ok: false; sure: boolean; why: Text }> {
    log.hideId(userId); const t0 = Date.now()
    try {
      const { x, line } = await ask(['contact', 'user', 'get', '--ids', userId, '-f', 'json']), one = staff(x).find((p) => p.userId === userId), yes = !!one && (!one.corpId || one.corpId === who?.corpId)
      log.say(`核对一位同事在不在本公司的通讯录里：${line}，${yes ? '在' : one ? '是别家公司的，不算' : '没有这个人'}`); return yes ? { ok: true, name: one.name } : { ok: false, sure: true, why: '' }
    } catch (e) { log.say(`核对一位同事在不在本公司的通讯录里，没查成，${Date.now() - t0}ms：${explain(e)}`); return { ok: false, sure: false, why: shownError(e, (s) => log.mask(s).slice(0, 80)) } }
  }
  /** 消息里的编号是本公司的谁：返回 userId。机器人和公司外的人，钉钉照样说成功，只是没有员工号，这时返回空的。 */
  async function whois(openId: string): Promise<string> {
    log.hideId(openId); const { x, line } = await ask(['contact', 'user', 'get-by-open-dingtalk-id', '--id', openId, '-f', 'json']); if (x.success !== true) throw new Error(forLog(`${line}，没说成功`))
    const got = find(x, 'user_id') || find(x, 'userId'); if (got) log.hideId(got); log.say(`查来信的人是不是本公司的：${line}，${got ? '是' : '没有员工号，按公司外的人算'}`); return got
  }
  /** 主动发的那一条到了哪个会话。刚发完钉钉可能还没有，隔一会儿再问一次；两次都没有就是空的，等它送回来时再认。 */
  async function locate(task: string): Promise<string> {
    const b = box; for (const [i, wait] of LOCATE.entries()) {
      await new Promise((r) => { setTimeout(r, wait).unref?.() }); if (!b || box !== b) return ''
      const { x, line } = await ask(['chat', 'message', 'query-send-status', '--open-task-id', task, '-f', 'json']), conv = find(x, 'openConversationId'); log.say(`问主动发的那一条到了哪个会话：${line}，${conv ? `问到了${i ? `，第 ${i + 1} 次才有` : ''}` : '回应里还没有会话'}`); if (conv) return conv
    } return ''
  }
  /** 不管套了几层，找到这个名字的值。 */
  function find(v: unknown, name: string): string { if (!v || typeof v !== 'object') return ''; for (const [k, x] of Object.entries(v)) { const y = k === name && typeof x === 'string' ? x : find(x, name); if (y) return y } return '' }
  /** 问一次 dws。line 是给日志看的那句：运行了什么、多久、退出码。 */
  async function ask(args: string[]): Promise<{ x: Rec; line: string }> {
    const cli = o.cli(); if (!cli) throw new Error(forLog('停下来了')); const full = [...args, ...profile()], r = await cancelable(cli, full, 60000, quit.signal), line = how(cli, full, r); if (r.code !== 0) throw new Error(forLog(`${line}，它说：${reason(r)}`))
    try { return { x: JSON.parse(r.out) as Rec, line } } catch { throw new Error(forLog(`${line}，回应看不懂`)) } // 不抄内容
  }
  // ---------- 账号 ----------
  /** 全部停下。why 写清楚是谁、因为什么：人点的、登录变了、插件要停。 */
  const stopAll = async (why: string): Promise<void> => { const ls = lanes.filter((l) => l.run), n = runs(ls); if (n) log.say(`停止监听「${who?.org || who?.name || '这个账号'}」：${names(ls.map((l) => l.kind))}，${n} 个监听程序，因为${why}`); clearTimeout(gluing); clearTimeout(poll); poll = undefined; looks = since = 0; quit.abort(); quit = new AbortController(); await Promise.all(lanes.map((l) => shut(l, why))) }
  function trim(): void { const x = o.limits(); if (!x || !box) return; trimmed = Date.now(); box.trim(x.personalDays) }
  async function enter(w: Account): Promise<void> {
    boxWhy = ''; try { box = await openInbox(inboxDir(w.corpId, w.userId), { name: w.name, org: w.org }, log); trim() } catch (e) { const why = m('events.why.boxBroken', { why: whyOf(e) }); boxWhy = why; log.say(`存个人事件的文件打不开：${explain(e)}`); throw new Told(why, { cause: e }) }
    box.twin(o.twin); box.already(o.already); box.told((m) => { const w = o.told(m); if (w) heard.set(w, (heard.get(w) ?? 0) + 1); return !!w }); old(box); box.sweep(); for (const k of ALL) { const t = Number(box.get(`last.${k}`)); if (t) last.set(k, t) } const id = box.get('me'); if (id) log.hideId(id)
  }
  /** 0.2.0 只收不处理，现在要有 bot 才收。原来开着的：停下，记着是哪几种；「钉钉消息」拆成私聊和群消息，记着的各抄一份。存下的不动。 */
  function old(b: Inbox): void {
    const was = b.get('on'); if (!was) return; const ks = was.split(',').flatMap((k) => (k === 'msg' ? BOTH : isKind(k) ? [k] : []))
    for (const p of ['last', 'ok']) { const v = b.get(`${p}.msg`); if (v) for (const k of BOTH) b.set(`${p}.${k}`, v) } for (const p of ['last', 'ok', 'done', 'from']) b.set(`${p}.msg`, ''); for (const k of CHAT) { b.set(`done.${k}`, ''); b.set(`from.${k}`, '') }
    b.set('kinds', ks.join(',') || '-'); b.set('no', ALL.filter((x) => !ks.includes(x)).join(',') || '-'); b.set('on', ''); b.set('need', 'choose'); log.say(`个人事件：上一版开着 ${names(ks)}。现在监听要先选一个 bot，所以先停下，等主人选；存下的都还在`)
  }
  const picked = (b: Inbox, k = 'bot'): { id: string; name: string } | null => { try { const y = JSON.parse(b.get(k) || 'null') as { id: string; name: string } | null; return y?.id ? y : null } catch (e) { log.say(`记着的 bot 读不出来：${explain(e)}`); return null } }
  /** 这一家要收哪几种：主人没关掉的，去掉这一家自己开不了的（比如没有邮箱）。0.3.4 只有一份「开着哪几种」，头一次用到时拆开。 */
  function kindsOf(b: Inbox): Kind[] {
    const shut = o.shut(), k = b.get('kinds'); if (!b.get('no')) { const again = !shut.includes('mail') && misread((x) => b.get(x)); b.set('no', (k ? ALL.filter((x) => !k.split(',').includes(x) && !shut.includes(x) && !(again && x === 'mail')) : []).join(',') || '-'); if (again) log.say(`「${who!.org}」的邮件再试一次：上一版查邮箱读错了，没开成，不算主人关掉的`) }
    const no = b.get('no').split(','), ks = ALL.filter((x) => !shut.includes(x) && !no.includes(x)); b.set('kinds', ks.join(',') || '-'); return ks
  }
  /** 照记着的来：不是默认就接着收、接着交。 */
  function resume(b: Inbox): void {
    const x = b.get('mode'); if (!isMode(x) || x === 'off') return; const y = picked(b); if (!y) { b.set('mode', ''); b.set('need', 'choose'); log.say('没有记着交给哪个 bot，不监听'); return }
    mode = x; bot = y; for (const one of kindsOf(b)) want.add(one); log.say(`个人事件：${mn(x)}，交给「${y.name}」，开着 ${names([...want]) || '（一种都没开）'}`); pilot.start(b, y, who!.name, x); void me.look()
  }
  /** 回到默认：都停下。哪几种开着留着，下次照旧。gone：bot 没了，不是人点的。 */
  const leave = (need: '' | 'gone', why = forLog(need ? '选的 bot 不在了' : '主人切回了默认')): Promise<unknown> => turn(forLog('停止监听'), async () => {
    if (mode === 'off') { if (!need && box?.get('need')) { box.set('need', ''); box.pending.clear(); log.say('个人事件：先用默认') } return } if (need) box?.set('was', mode); log.say(`个人事件：回到默认，停止监听，因为${why}`); mode = 'off'; bot = null; box?.set('mode', ''); box?.set('need', need); want.clear(); asked.clear(); failed.clear(); gaps.clear(); await Promise.all([stopAll(why), pilot.stop(need ? 'swap' : 'off')]); if (box) for (const k of CHAT) { box.set(`done.${k}`, ''); box.set(`from.${k}`, '') } for (const l of lanes) Object.assign(l, { used: 0, tries: 0, drops: 0 })
  }).then(() => { changed(); o.moved() })
  function drop(): void { mode = 'off'; bot = null;  box?.close(); box = null; boxWhy = ''; want.clear(); asked.clear(); failed.clear(); gaps.clear(); last.clear(); rival = clumsy = glueAt = calm = renewed = oldBus = 0; for (const l of lanes) Object.assign(l, { alone: false, outAt: 0, used: 0, tries: 0, until: 0, base: '', drops: 0 }) }
  /** 半分钟看一次：连着就把「收全到什么时候」往前挪；别的程序停了没有；过期的清掉。 */
  const tick = setInterval(() => {
    if (dead || !box) return
    try { for (const k of CHAT) if (laneOf(k).up && !gaps.has(k)) box.set(`done.${k}`, String(Date.now())); if (Date.now() - trimmed > DAY / 4) trim() } catch (e) { log.say(`个人事件的数据库写不进去：${explain(e)}`) }
    void fillAll(); void work(); void neighbours(); if (mode !== 'off' && !paused && me.due()) void me.look()
  }, MINUTE / 2); tick.unref?.()
  /** 别的程序：没开成的，看它停了没有；开着的，隔两分钟看有没有后来的，看到了就半分钟看一次，等它停。只提醒，不停自己。 */
  let scanning = false, rival = 0, seen = 0
  async function neighbours(): Promise<void> {
    const stuck = [...failed].filter(([, f]) => f.conflict), up = CHAT.some((k) => laneOf(k).up); if (!up) rival = 0; const due = up && (rival > 0 || Date.now() - seen > 2 * MINUTE - 1000)
    if ((!stuck.length && !due) || scanning || paused) return; scanning = true
    try {
      const p = await rivalsNow(), n = p.length; if (due) { seen = Date.now(); const was = rival; rival = n ? rival + 1 : 0; if (!was && n) log.say(`正在收的时候，发现别的程序也在收钉钉消息，进程编号 ${p.join('、')}`); if (was && !n) log.say('别的程序不收了'); if (!was !== !rival) changed() }
      let go = false; for (const [k, f] of stuck) { if (n) { f.clear = 0; continue } if (++f.clear < 2) continue; if (failed.get(k) === f) failed.delete(k); go ||= want.has(k) } if (go) { log.say('别的程序不收了，自动打开'); void turn(forLog('自动打开'), () => open(CHAT.map(laneOf).filter((l) => !l.up), forLog('别的程序不收了'))) } if (stuck.length && !n) changed()
    } catch (e) { log.say(`看别的程序还在不在收时出错：${explain(e)}`) } finally { scanning = false }
  }
  const no = (message: Text): Done => ({ ok: false, message })
  return {
    rows: (): EventRow[] => ALL.map((id) => { const f = failed.get(id); return { id, on: want.has(id), status: f ? 'failed' : !want.has(id) ? 'off' : laneOf(id).up ? 'on' : 'opening', why: f?.why ?? '', lastAt: last.get(id) ?? 0 } }),
    active: (): boolean => want.size > 0,
    /** 正在做的都做完以后，有没有开着的。 */
    settled: (): Promise<boolean> => line.then(() => want.size > 0),
    /** bot 来查这一类时，本机是什么情况。tips 是查到的可能不全的原因，写给 bot 看，照现在的语言。 */
    local(topic: Topic): { who: string; box: Inbox | null; on: boolean; any: boolean; since: number; tips: string[] } {
      const k = topic === 'chats' ? CHAT.find((x) => want.has(x)) ?? 'dm' : FROM[topic], on = want.has(k), since = Number(box?.get(`from.${k}`) ?? 0), tips = [...(topic === 'chats' && on && !(want.has('dm') && want.has('group')) ? [t('events.tip.only', { kinds: list(CHAT.filter((x) => want.has(x)).map((x) => m('events.quote', { name: kindName(x) }))) })] : []), ...(on && !laneOf(k).up ? [t('events.tip.down')] : (topic === 'chats' ? gaps.size : 0) ? [t('events.tip.filling')] : [])]
      return { who: who?.name ?? '', box, on, any: want.size > 0, since, tips }
    },
    /** 想开着、却没在收的，和没补上的。刚点就没开成的不算：那一行自己写着。 */
    troubles(): Trouble[] {
      const x = (k: Kind, key: string, badge: keyof typeof BADGES, msg: Text, act: Trouble['act']): Trouble => ({ key: `event.${k}${key}`, source: kindName(k), level: badge === 'failed' ? 'danger' : 'warning', badge: m(BADGES[badge]), msg, act, botId: '', id: '' })
      return [...(box?.get('need') ? [{ ...x('dm', '', 'idle', box.get('need') === 'gone' ? m('events.need.gone') : m('events.need.choose'), 'events'), key: 'event.need', source: m('events.source.personal'), level: 'warning' as const }] : []), ...(mode === 'auto' && box?.get('auth') ? [{ ...x('dm', '', 'paused', m('events.autoPaused', { why: authText(box.get('auth')) })
, 'events'), key: 'event.auth', source: modeName('auto'), level: 'danger' as const }] : mode === 'auto' && box && !box.self() ? [{ ...x('dm', '', 'paused', m('events.autoPaused', { why: UNSURE }), 'events'), key: 'event.self', source: modeName('auto'), level: 'danger' as const }] : []), ...pilot.troubles(), ...(boxWhy ? [x('dm', '.file', 'failed', boxWhy, 'events')] : []), ...[...failed].filter(([k]) => want.has(k)).map(([k, f]) => x(k, '', 'failed', f.why === TAKEN ? m('events.takenClose', { why: TAKEN }) : f.why, 'events')), ...(rival ? [x(CHAT.find((k) => laneOf(k).up) ?? 'dm', '.rival', 'partial', m('events.rival'), '')] : []), ...[...gaps].filter(([, g]) => g.why).map(([k]) => x(k, '.gap', 'gap', m('events.gap'), ''))]
    },
    /** 这一家现在怎样。w 空的是没登录着；plan 空的是登录着但不收，存下的照样能查。why 是为什么变成这样，写进日志。返回时已经停好、换好，监听还在后面开。 */
    account(w: Account | null, plan: Plan | null, why: string): Promise<unknown> {
      const same = who?.corpId === w?.corpId && who?.userId === w?.userId; if (dead || (same && (plan ? mode !== 'off' || Date.now() < retryAt : mode === 'off'))) return Promise.resolve()
      return turn(forLog('换登录'), async () => {
        const was = mode, back = !!w && out; if (!same || was !== 'off') { await stopAll(why); await pilot.stop('sleep') } if (was !== 'off' && !plan) log.say(`「${who?.org || who?.name}」停下以后先不重开，因为${why}`)
        const keep = same && box; if (keep) { mode = 'off'; bot = null; want.clear(); asked.clear(); failed.clear(); gaps.clear() } else drop(); who = w; out = !w; if (dead || !w) return
        if (!box && (plan || hasInbox(inboxDir(w.corpId, w.userId)))) try { await enter(w) } catch { retryAt = Date.now() + 5 * MINUTE; return } // 原因 enter 已经写了
        if (!plan) { if (was === 'off') log.say(`「${w.org || w.name}」登录着，不监听，因为${why}`); return }
        const b = box!; if (b.get('mode') !== plan.mode) b.set('mode', plan.mode); if (picked(b)?.id !== plan.bot.id) b.set('bot', JSON.stringify(plan.bot)); b.set('need', ''); log.say(`开始监听「${w.org || w.name}」：${mn(plan.mode)}，因为${why}`)
        const first = !b.get('kinds'); resume(b); if (first) for (const k of want) asked.set(k, 'all'); void work(); if (back) recheck(); void turn(forLog('都打开'), () => open(lanes, why)).then(changed)
      }).then(() => { changed(); o.moved() })
    },
    /** 主人关掉了这一家：停下，没交的不交了。 */
    leave: (why: string): Promise<unknown> => leave('', why), gone: (): Promise<unknown> => leave('gone'),
    /** 没开成的都再开一次。 */
    retry(): Done { const ks = [...failed.keys()].filter((k) => want.has(k) || failed.get(k)!.hold); for (const k of ks) { failed.delete(k); want.add(k); laneOf(k).used = laneOf(k).drops = 0; laneOf(k).alone = false }; if (ks.length) void turn(forLog('重试'), () => open(ks.map(laneOf), forLog('点了重试'))).then(changed); changed(); return { ok: true, message: '' } },
    /** 从这一刻起不再替主人发。 */
    quiet: (): void => pilot.quiet(true), mode: (): Mode => mode, bad: (): Text => boxWhy,
    /** 别家来问：这一条你存了没有。编号一样；或者都是私聊、发的人和内容一样、只差一点点时间，返回差多少毫秒。 */
    has(m: Msg): { gap: number } | null { return box?.has(m) ?? null }, /** 存东西的文件夹，没开着就是空的。 */ dir: (): string => box?.dir ?? '', met: (id: string): void => { box?.met(id); pilot.kick() },
    /** 这个时间前后，由这一家提醒的邮件；没在提醒就没有。 */
    letters: (at: number): Letter[] => (mode === 'off' || paused || dead ? [] : box?.letters(at) ?? []), claim: (mail: string, chat: string): void => box?.claim(mail, chat),
    /** 要退出登录了：先停下，等退完再说。返回的函数用来接着收。 */
    async hold(why: string): Promise<() => void> { paused = true; pilot.hold(true); await turn(forLog('停下'), () => stopAll(why)); changed(); return () => { paused = false; pilot.hold(false); void turn(forLog('接着收'), async () => { if (!who || mode === 'off') { log.say('没有接着收：这一家已经退出，或者没在监听'); return } void work(); recheck(); await open(lanes, forLog('接着收')) }) } },
    /** 现在是哪一种，交给哪个 bot；last 是最近一次选的 bot。 */
    now: (): { mode: Mode; bot: { id: string; name: string } | null; last: string; halt: Halt | null } => {
      const x = bot && o.bot(bot.id), last = box && picked(box), need = box?.get('need'), was = box?.get('was'), halt = (why: Halt['why'], m: unknown, name = '', n = 0): Halt => ({ why, mode: isMode(m) && m !== 'off' ? m : 'copilot', name, n })
      return { mode, bot: bot && { id: bot.id, name: x?.name ?? bot.name }, last: last?.id ?? '', halt: x?.paused ? halt('paused', mode, x.name) : need === 'gone' ? halt('gone', was, last?.name) : need ? halt('choose', '', '', (box!.get('kinds') || '-').split(',').filter(isKind).length) : mode === 'auto' && box?.get('auth') ? halt(box.get('auth') === DENIED ? 'denied' : 'auth', mode, x?.name ?? bot?.name) : mode === 'auto' && box && !box.self() ? halt('self', mode, x?.name ?? bot?.name) : null }
    },
    /** 换一种。副驾驶和全自动必须有 bot；已经开着时也用来换 bot。换成全自动要主人确认过。 */
    async choose(to: Mode, b: { id: string; name: string } | null, agreed = false): Promise<Done> {
      const off = !!box?.get('need') || !!(bot && o.bot(bot.id)?.paused); if (!who) return no(m('events.signInFirst')); if (to !== 'auto') pilot.quiet(true) // 马上不再发，不等前面排着的做完
      if (to === 'off') { await leave(''); return mode === 'off' ? { ok: true, message: off ? m('events.done.backSilent') : m('events.done.toSilent') } : no(m('events.failed')) }
      if (!b) { pilot.quiet(false); return no(m('events.chooseBot')) } if (mode === to && bot?.id === b.id) { if (to !== 'auto' || !box) return { ok: true, message: '' }; if (!box.get('auth')) { if (box.self()) return { ok: true, message: '' }; return { ok: true, message: await me.look(true) ? m('events.done.sure') : m('events.done.stillUnsure') } } const p = await probe(); return { ok: true, message: p || m('events.done.authOk') } } if (to === 'auto' && !agreed) return no(m('events.confirmAuto')); const from = mode, need = box?.get('need')
      const now = who, r = await turn(forLog('开始监听'), async (): Promise<Text> => {
        if (who !== now || dead) return ''; if (!box) try { await enter(now) } catch (e) { return whyOf(e) } // 原因 enter 已经写进日志了
        const was = mode, before = want.size; if (was !== 'off') await pilot.stop('swap', bot?.id === b.id); box!.set('mode', to); box!.set('bot', JSON.stringify(b)); box!.set('need', ''); log.say(`个人事件：${was === 'off' ? '开始' : was === to ? '换 bot，' : `从${mn(was)}换成`}${mn(to)}，交给「${b.name}」`)
        if (was === 'off') { want.clear(); if (need !== 'gone') box!.pending.clear() } resume(box!); if (was !== 'off') return ''; if (!box!.get('kinds')) remember(); for (const k of want) asked.set(k, 'all'); log.say(`开着 ${want.size} 种${before ? `，原来 ${before} 种` : ''}`); changed(); void turn(forLog('都打开'), () => open(lanes, forLog('刚开始'))).then(changed); return ''
      }); changed(); o.moved(); if (r === undefined || r) { pilot.quiet(false); return no(r || m('events.failed')) }
      if (to === 'auto' && box?.get('auth')) { const p = await probe(); if (p) return { ok: true, message: p } } if (to === 'auto' && box && !box.self() && !await me.look()) return { ok: true, message: m('events.remindOnly.self') }; const name = modeName(to), bn = b.name; return { ok: true, message: need === 'choose' && to === 'copilot' ? m('events.done.resumed', { mode: name, bot: bn }) : off ? m('events.done.continued', { bot: bn }) : from === to ? m('events.done.swapped', { bot: bn }) : to === 'auto' ? m('events.done.autoOn', { mode: name, bot: bn }) : from === 'auto' ? m('events.done.autoOff', { mode: name }) : m('events.done.switched', { mode: name, bot: bn }) }
    },
    /** bot 有变化：暂停了、恢复了、删了。 */
    botsChanged: (): void => pilot.kick(), robotSays: (text: string): void => pilot.robotSays(text),
    /** 点了一个开关。只管开始，结果看 rows：开着要等钉钉回应，不让界面等。 */
    set(k: Kind, on: boolean): Done {
      if (!who) return no(m('events.signInFirst')); if (mode === 'off') return no(m('events.chooseMode')); const now = who; log.say(`「${kn(k)}」：点了${on ? '打开' : '关闭'}`); failed.delete(k); laneOf(k).used = laneOf(k).drops = 0; if (!on) laneOf(k).tries = 0; if (on) { want.add(k); asked.set(k, 'one'); box?.set('no', (box.get('no') || '-').split(',').filter((x) => x !== k).join(',') || '-') } else { want.delete(k); asked.delete(k); gaps.delete(k) }
      void turn(forLog(on ? '打开' : '关闭'), async () => {
        if (who !== now || dead) return; if (!box) try { await enter(now) } catch (e) { fail(k, whyOf(e), { hold: true }); return } // 原因 enter 已经写进日志了
        remember(); if (!on) box!.set(`from.${k}`, ''); if (!on && CHAT.includes(k)) box!.set(`done.${k}`, ''); if (on) await open([laneOf(k)], forLog('点了打开')); else await off(laneOf(k))
      }).then(changed); changed(); return { ok: true, message: '' }
    },
    /** 全部删除时用：停下，合上文件。 */
    clear: (): Promise<unknown> => turn(forLog('清空个人事件'), async () => { await stopAll(forLog('主人点了全部删除')); await pilot.stop('off'); drop() }),
    async stop(): Promise<void> { dead = true; clearInterval(tick); clearTimeout(watch); pilot.end(); await Promise.all([stopAll(forLog('插件要停了')), pilot.stop('sleep')])
; await Promise.race([line, new Promise((r) => setTimeout(r, 1500))]); box?.close(); box = null }
  }
}
