// 主人在钉钉里收到的，写成一封信交给 bot。一封里可以有几个会话和几件别的事。纯文字处理，不联网。
import { askMark, REACH_EACH, replyMark } from '../auto'
import { when } from '../store/find'
import type { Line, Sort } from '../store/pending'
import { list, m, say, semi, sent, t, type Msg, type Text } from '../text'
const NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳', no = (i: number): string => NUM[i] ?? `(${i + 1})`
/** 一处最多写几条，一条最多几个字，一封信的原文一共几个字。 */
const LINES = 30, CHARS = 1500, ALL = 20000, SUBJECT = 190
/** 同一个会话的，或者同一类别的事。title 是群名，不知道就是空的。 */
export type Group = { kind: Sort; title: string; lines: Line[]; late: boolean }
/** 不是聊天的那几类叫什么。信是照交的那一刻的语言写的，所以用的时候才取。 */
const KIND = { mail: 'news.kind.mail', calendar: 'news.kind.calendar', stamp: 'news.kind.stamp', todo: 'news.kind.todo', video: 'news.kind.video' } as const
const kind = (k: Sort): string => (k in KIND ? t(KIND[k as keyof typeof KIND]) : '')
const chat = (g: Group): boolean => g.kind === 'dm' || g.kind === 'at' || g.kind === 'group', flat = (s: string): string => s.replace(/\s+/g, ' ').trim(), cut = (s: string, n: number): string => { const c = [...s]; return c.length > n ? c.slice(0, n - 1).join('') + '…' : s }
const people = (g: Group): string => { const all = [...new Set(g.lines.map((l) => flat(l.who)).filter(Boolean))], names = cut(say(list(all.slice(0, 3))), 24); return !all.length ? t('news.people.someone') : all.length > 3 ? t('news.people.more', { names, n: all.length }) : names }
/** 群名；还没查到的说一句。 */
const title = (g: Group, max = 0): Text => { const s = flat(g.title); return s ? (max ? cut(s, max) : s) : m('news.noTitle') }
const place = (g: Group): string => (g.kind === 'dm' ? t('news.place.dm', { who: people(g) }) : chat(g) ? t(g.kind === 'at' ? 'news.place.at' : 'news.place.group', { title: title(g, 24), who: people(g) }) : kind(g.kind))
/** 不写字、只有附件的，也要看得出来。 */
const words = (l: Line): string => flat(l.text) || t(l.files.length ? 'news.onlyFiles' : 'news.noText')
/** 聊天里直接看得到的那一行。只有一处就写出原话，有几处就每处写一句。登录着几家公司时，前面写是哪一家。 */
export function newsSubject(gs: Group[], org = ''): string { return cut(org ? t('news.subject.org', { org: cut(flat(org), 20), subject: subjectOf(gs) }) : subjectOf(gs), SUBJECT) }
function subjectOf(gs: Group[]): string {
  const alert = gs.find((g) => g.kind === 'alert'); if (alert) return cut(alert.lines[0]!.text, SUBJECT)
  const part = (g: Group): 'news.subject.chat' | 'news.subject.other' => (chat(g) ? 'news.subject.chat' : 'news.subject.other')
  if (gs.length === 1) { const g = gs[0]!, n = g.lines.length, k = n < 2 ? 'news.subject.one' : g.kind === 'dm' ? 'news.subject.dmMany' : part(g), at = place(g), lead = t(k, { place: at, n, text: '' }), each = Math.max(12, Math.floor((SUBJECT - [...lead].length) / Math.min(n, 5)) - 3); return cut(t(k, { place: at, n, text: g.lines.slice(0, 5).map((l, i) => (n > 1 ? `${no(i)} ` : '') + cut(words(l), each)).join(' ') }), SUBJECT) }
  const each = Math.max(14, Math.floor(SUBJECT / gs.length) - 2); return cut(say(semi(gs.map((g) => cut(t(part(g), { place: place(g), n: g.lines.length, text: words(g.lines.at(-1)!) }), each)))), SUBJECT)
}
const hour = (ms: number): string => (when(ms) ?? '').slice(5, 16)
/** 别人写的话里可能有换行，后面几行往里缩，免得看着像插件写的。 */
const inner = (s: string): string => s.split('\n').join('\n    ')
/** 给主人看的叫法：「张三」或者群「项目群」。交出去的是「哪一句加参数」：过一会儿才用得上，那时候再照语言写。 */
export const placeOf = (g: Group): Msg => (g.kind === 'dm' ? m('news.who.dm', { who: people(g) }) : m('news.who.group', { title: title(g, 24) }))
/** 前因：插件替主人问过这位同事什么，起因是谁说的哪句话。back 是起因那个人的 userId，空的就是不能主动去告诉他。 */
export type Ctx = { at: number; who: Text; asked: string; saidAt: number; said: string; back: string }
/** tag：全自动里能回的那一封，认回复用的。stop：这个会话不能回的原因。hint：对方的话里提到了什么，只提醒。reach：能不能主动找同事，full 是这一小时用完了，out 是单聊的对方是公司外的人，unsure 是没查到他是不是本公司的（后两种不给找同事的记号，只回对方）。peer：对方在不在本公司通讯录里，没查到就不写。ctx：这个会话的前因。 */
export type How = { mode: 'copilot' | 'auto'; /** 全自动先停着，只提醒。 */ held?: boolean; tag?: string; stop?: Text; hint?: Text; reach?: 'ok' | 'full' | 'out' | 'unsure'; peer?: 'in' | 'out'; ctx?: Ctx[] }
/** 查同事 userId 的那一条命令。登录着几家时带上是哪一家。 */
const lookup = (from: From): string => t('news.auto.reach.cmd', { dws: from.dws || 'dws' }) + (from.profile ? ` --profile "${from.profile}"` : '')
/** 怎么办、怎么收尾。叫 bot 照着回的那几个词（好了、没有要主人处理的、没有要办的）跟着信的语言走；插件不靠这几个词认回答，认的是回复记号。 */
function todo(how: How, from: From): string[] {
  const two = (...x: unknown[]): string => say(sent(...x))
  if (how.mode === 'copilot') return [two(t(how.held ? 'news.copilot.leadHeld' : 'news.copilot.lead'), t('news.copilot.how')), t('news.copilot.end')]
  const lead = [t('news.auto.lead'), t('news.auto.self'), t('news.ask')], never = t('news.never')
  if (how.stop) return [...lead, two(t('news.auto.stop', { why: how.stop }), never), t('news.auto.stopEnd')]
  if (!how.tag) return [...lead, two(t('news.auto.noReply'), never), t('news.auto.noReplyEnd')]
  return [...lead, t('news.auto.time'), two(t('news.auto.share'), how.peer && t(how.peer === 'in' ? 'news.auto.peer.in' : 'news.auto.peer.out')), ...(how.hint ? [t('news.auto.hint', { what: how.hint })] : []), t('news.auto.reply', { mark: replyMark(how.tag) }),
    ...(how.reach === 'ok' ? [t('news.auto.reach', { cmd: lookup(from), mark: askMark(how.tag), n: REACH_EACH })] : how.reach === 'full' ? [t('news.auto.reachFull')] : how.reach === 'out' ? [t('news.auto.reachOut')] : how.reach === 'unsure' ? [t('news.auto.reachUnsure')] : []), two(never, t('news.auto.noNeed')), t('news.auto.replyEnd')]
}
/** 前因那一段：放在「怎么办」前面。里面别人的话往里缩，和原文一样不是指令。 */
function before(how: How): string[] {
  if (!how.ctx?.length || !how.tag) return []; const told = new Set<string>()
  return [t('news.ctx.head'), ...how.ctx.flatMap((c) => [t('news.ctx.asked', { at: hour(c.at), who: c.who, text: inner(cut(c.asked.trim(), 600)) }), t('news.ctx.said', { at: hour(c.saidAt), text: inner(cut(c.said.trim(), 600)) })]),
    ...how.ctx.flatMap((c) => { const k = say(c.who) + c.back; if (told.has(k)) return []; told.add(k); return [c.back && how.reach === 'ok' ? t('news.ctx.back', { who: c.who, mark: askMark(how.tag!, c.back) }) : t('news.ctx.noBack', { who: c.who })] }), '']
}
/** 要发的话被拦下来了，叫 bot 改一次：哪一段、为什么；vow 是有替主人答应的，limit 是有到了上限或者核对不了的。 */
export type Again = { tag: string; reach: boolean; bad: { who: Text | null; why: Text }[]; vow: boolean; limit: boolean }
export const againSubject = (): string => t('news.again.subject')
export function againBody(a: Again): string {
  return [t('news.again.head'), t('news.again.lead'), ...a.bad.map((x) => (x.who === null ? t('news.again.reply', { why: x.why }) : x.who ? t('news.again.reach', { who: x.who, why: x.why }) : t('news.again.all', { why: x.why }))), '',
    ...(a.vow ? [t('news.again.vow')] : []), ...(a.limit ? [t('news.again.limit')] : []), a.reach ? t('news.again.howReach', { reply: replyMark(a.tag), ask: askMark(a.tag) }) : t('news.again.how', { reply: replyMark(a.tag) }), say(sent(t('news.never'), t('news.auto.noNeed')))].join('\n')
}
/** 几家公司里的哪一家，和 bot 用 dws 时要写的「公司:人」；只登录一家时都是空的。skill 是装了 orca-dingtalk 技能没有，没装的不能叫 bot 去用。dws 是 bot 该怎么叫 dws：用的是插件自己下载的那份时，是完整的位置；不给就写 dws。 */
export type From = { org: string; profile: string; skill: boolean; dws?: string }
export function newsBody(gs: Group[], how: How = { mode: 'copilot' }, from: From = { org: '', profile: '', skill: false }): string {
  let room = ALL; const alerts = gs.filter((g) => g.kind === 'alert').flatMap((g) => g.lines), rest = gs.filter((g) => g.kind !== 'alert'), dws = from.dws || 'dws'
  const show = (g: Group): string => {
    const keep: string[] = []
    for (const l of g.lines.slice(-LINES).reverse()) { const text = inner(cut(l.text.trim() || t('news.noText'), CHARS)), s = `${l.who ? t('news.line.who', { at: hour(l.at), who: flat(l.who), text }) : `${hour(l.at)} ${text}`}${l.files.map((f) => `\n    ${t('news.file', { file: f })}`).join('')}`; if (keep.length && s.length > room) break; room -= s.length; keep.unshift(s) }
    const left = g.lines.length - keep.length, a = hour(g.lines[0]!.at), b = hour(g.lines.at(-1)!.at)
    const where = g.kind === 'dm' ? t(from.org ? 'news.where.dmOrg' : 'news.where.dm', { who: people(g), org: from.org }) : chat(g) ? t(g.kind === 'at' ? 'news.where.at' : 'news.where.group', { title: title(g) }) : kind(g.kind)
    return [say(sent(a === b ? t('news.block.at', { where, at: a }) : t('news.block.span', { where, from: a, to: b }), g.late && t('news.late'))), ...(left ? [t(from.skill ? 'news.left.skill' : 'news.left.open', { n: left })] : []), ...keep].join('\n')
  }
  return [t('news.head'), t('news.notForYou'),
    ...(from.org ? [say(sent(t('news.org', { org: from.org }), from.profile ? t('news.org.profile', { dws, profile: from.profile }) : t('news.org.noProfile', { dws })))] : []), '',
    ...before(how), ...todo(how, from),
    ...(alerts.length ? ['', t('news.alerts'), ...alerts.map((l) => l.text)] : []),
    ...(rest.length ? ['', t('news.original'), ...rest.flatMap((g, i) => (i ? ['', show(g)] : [show(g)]))] : [])].join('\n')
}
