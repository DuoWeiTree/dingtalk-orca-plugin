// 交给 bot 的信怎么写。让人打开 Orca 聊天就能看到「谁说了什么 → 回了什么」。纯文字处理，不联网。
// Orca 的来信行只显示主题这一行（正文要点开），最多 200 字；bot 每轮的最后一条消息是直接显示的。所以两处都要有原话。
// 信照写的时候的界面语言写，写好就不改。认 bot 回答的地方（stripClosing）两种语言一直都认：bot 可能在换语言以后才回答上一封信。
import type { Got } from '../dingtalk/media'
import { canSend, markOf } from '../outbox'
import { noMore, rule, WAIT_MARK } from '../filter/turns'
import type { Quote } from '../store/history'
import { t } from '../text'
export const SUBJECT_MAX = 190, QUOTE_MAX = 500
const NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳', no = (i: number): string => NUM[i] ?? `(${i + 1})`
export type Part = { text: string; quotes: Quote[]; files: Got[] }
/** 都是事实：谁发的、是不是主人、在哪说的。parts 是还没正式回答的每一条。 */
export type Letter = { name: string; staffId: string; isOwner: boolean; group: boolean; groupName: string; parts: Part[]; text: string; follow: boolean; reminder: boolean; holdSeconds: number; /** 发文件的记号里带的编号；空的就是这个人不能收文件。 */ fileTag: string }
export const span = (s: number): string => (s % 60 ? t('time.seconds', { n: s }) : t('time.minutes', { n: s / 60 }))
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim(), cut = (s: string, n: number): string => { const c = [...s]; return c.length > n ? c.slice(0, n - 1).join('') + '…' : s }
const lines = (parts: Part[], max: number): string[] => parts.map((p) => p.quotes.map((q) => (q.found ? t('letter.line.quote', { text: cut(flat(q.text) || t('letter.noText'), max) }) : t('letter.line.quoteLost'))).join('') + (p.text.trim() || t('letter.line.empty')))
/** 聊天里直接看得到的那一行。多条时每条平分位置，保证每条都露头。 */
export function subjectOf(l: Letter): string {
  const L = lines(l.parts, 20).map(flat), many = L.length > 1, who = cut(flat(l.name), 20) + (l.group ? t('letter.subject.inGroup') : ''), extra = many ? 3 : 0
  const lead = l.reminder ? t('letter.subject.reminder', { who, span: span(l.holdSeconds) }) : many ? t('letter.subject.many', { who, n: L.length }) : t('letter.subject.one', { who }), out: string[] = []
  let room = SUBJECT_MAX - [...lead].length, left = L.length
  for (const [i, n] of L.map((s, i) => [i, [...s].length] as const).sort((a, b) => a[1] - b[1])) { const take = Math.min(n, Math.max(6, Math.floor(room / left--) - extra)); out[i] = (many ? no(i) + ' ' : '') + cut(L[i]!, take); room -= take + extra } // 短的先放，省下的位置留给长的
  return cut(lead + out.join(' '), 200)
}
const quoted = (parts: Part[]): string => lines(parts, 80).map((s, i, a) => { const c = [...s], short = c.length > QUOTE_MAX ? c.slice(0, QUOTE_MAX).join('') + t('letter.cut', { n: c.length }) : s; return ((a.length > 1 ? no(i) + ' ' : '') + short).split('\n').map((x) => '> ' + x).join('\n') }).join('\n>\n')
/** 写给 bot 的收尾格式；原话已经替它抄好。 */
function closing(l: Letter): string {
  return [t('letter.closing.title'), t('letter.closing.how'), '',
    t(l.group ? 'letter.closing.saidGroup' : 'letter.closing.said', { name: flat(l.name) }) + (l.reminder ? t('letter.closing.waited', { span: span(l.holdSeconds) }) : ''), quoted(l.parts), '', t('letter.closing.sent'), t('letter.closing.paste'),
    ...(l.reminder ? [] : ['', t('letter.closing.ifWait', { mark: WAIT_MARK }), t('letter.closing.waiting')]), '', t('letter.closing.each')].join('\n')
}
/** 怎么发文件。插件照样会逐个检查，这里只是告诉 bot 规矩。 */
function filesRule(l: Letter): string {
  if (!l.fileTag) return t('letter.files.none')
  return [t('letter.files.how'), markOf(l.fileTag, t('letter.files.path')), t('letter.files.rules', { can: canSend(), group: l.group ? t('letter.files.group') : '' })].join('\n')
}
/** 别人来问时的软约束：这台电脑上的钉钉登录是主人本人的。只是提醒，不拦。没有钉钉 ID 的不在本公司里，不能说成同事。用的时候才取，照当时的语言。 */
export const colleague = (): string => t('letter.colleague', { soft: t('letter.soft') })
export const outsider = (): string => t('letter.outsider', { soft: t('letter.soft') })
export function bodyOf(l: Letter): string {
  const who = t('letter.who', { name: l.name, kind: t(l.isOwner ? 'letter.who.owner' : 'letter.who.other'), id: l.staffId || t('letter.who.noId') })
  const soft = l.isOwner ? [] : [l.staffId ? colleague() : outsider()]
  if (l.reminder) return [t('letter.head.reminder'), who, ...soft, noMore(), '', closing(l)].join('\n')
  const show = (f: Got): string => (f.file ? t('letter.file.saved', { label: f.label, file: f.file }) : t('letter.file.failed', { label: f.label, why: f.why })), files = l.parts.flatMap((p) => p.files)
  return [t('letter.head.message'), who, l.group ? t('letter.from.group', { name: l.groupName || t('letter.from.noName') }) : t('letter.from.direct'), ...soft,
    t('letter.direct'), filesRule(l), rule(), ...(l.follow ? [t('letter.follow')] : []), '', closing(l), '', t('letter.section.words'), l.text || t('letter.onlyMention'),
    ...(files.length ? ['', t('letter.section.files'), ...files.map(show)] : []),
    ...l.parts.flatMap((p) => p.quotes).flatMap((q) => ['', t('letter.section.quote'), q.found ? t('letter.quote.found', { who: q.who, text: q.text || t('letter.quote.noText') }) : t('letter.quote.lost', { how: q.how }), ...q.files.map(show)])].join('\n')
}
/** 收尾格式的三处记号，中文、英文的写法一直都认（和文字表里 letter.closing.said、saidGroup、sent、waiting 对着）。 */
const SAID_HEAD = /^\s*(?:【[^\n]*在钉钉说】|\[[^\n]* said in (?:a )?DingTalk(?: group)?\])/i, SENT_LINE = /\n(?:【发回钉钉】|\[Sent back to DingTalk\])/i, STILL_WAITING = /\n→ (?:还没说完，先等|Not finished yet)/i
/** bot 把收尾格式误放进回答时，只留要发的那一段，免得把检查用的字发给对方。 */
export function stripClosing(text: string): { text: string; stripped: boolean } {
  const form = SAID_HEAD.test(text), sent = form ? SENT_LINE.exec(text) : null
  if (form && !sent && STILL_WAITING.test(text)) return { text: WAIT_MARK, stripped: true }
  const rest = sent ? text.slice(sent.index + sent[0].length).trim() : ''
  return rest ? { text: rest, stripped: true } : { text, stripped: false }
}
