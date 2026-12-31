// 主人在钉钉里收到的，写成一封信交给 bot。一封里可以有几个会话和几件别的事。纯文字处理，不联网。
import { replyMark } from '../auto'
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
/** tag：全自动里能回的那一封，认回复用的。stop：这个会话不能回的原因。 */
export type How = { mode: 'copilot' | 'auto'; /** 全自动先停着，只提醒。 */ held?: boolean; tag?: string; stop?: Text }
/** 怎么办、怎么收尾。叫 bot 照着回的那几个词（好了、没有要主人处理的、没有要办的）跟着信的语言走；插件不靠这几个词认回答，认的是回复记号。 */
function todo(how: How): string[] {
  const two = (...x: unknown[]): string => say(sent(...x))
  if (how.mode === 'copilot') return [two(t(how.held ? 'news.copilot.leadHeld' : 'news.copilot.lead'), t('news.copilot.how')), t('news.copilot.end')]
  const lead = t('news.auto.lead'), ask = t('news.ask'), never = t('news.never')
  if (how.stop) return [lead, two(t('news.auto.stop', { why: how.stop }), never), t('news.auto.stopEnd')]
  if (!how.tag) return [lead, ask, two(never, t('news.auto.noReply')), t('news.auto.noReplyEnd')]
  return [lead, ask, two(t('news.auto.reply', { mark: replyMark(how.tag) }), never), t('news.auto.noNeed'), t('news.auto.replyEnd')]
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
    ...todo(how),
    ...(alerts.length ? ['', t('news.alerts'), ...alerts.map((l) => l.text)] : []),
    ...(rest.length ? ['', t('news.original'), ...rest.flatMap((g, i) => (i ? ['', show(g)] : [show(g)]))] : [])].join('\n')
}
