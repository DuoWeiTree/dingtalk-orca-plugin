// 从存好的个人事件里查。只读。给 bot 看的：时间写成北京时间，去掉入会凭证这一类，太长的截短。
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import path from 'node:path'
import { list, m, t, type Msg } from '../text'
import { beijing, clean, type Rec } from './inbox'
/** 能查的六类：叫什么（文字表里的哪一句），存在哪张表，词在哪几列里找。 */
export const TOPICS = {
  chats: { name: 'find.topic.chats', table: 'messages', words: ['text', 'quoted', 'forwarded', "(SELECT group_concat(name,' ') FROM attachments a WHERE a.message_id=t.id)"] }, mails: { name: 'find.topic.mails', table: 'mails', words: ['subject', 'detail'] }, schedules: { name: 'find.topic.schedules', table: 'schedules', words: ['title', 'detail'] },
  approvals: { name: 'find.topic.approvals', table: 'approvals', words: ['title'] }, todos: { name: 'find.topic.todos', table: 'todos', words: ['subject', 'description'] }, meetings: { name: 'find.topic.meetings', table: 'meetings', words: ['title', 'inviter'] }
} as const
export type Topic = keyof typeof TOPICS
/** 这一类叫什么。给 bot 看的照当时的语言写，日志里用 inZh 写成中文。 */
export const topicName = (k: Topic): Msg => m(TOPICS[k].name)
export type Ask = { topic: Topic; /** 只查这一家公司的；空的就是几家都查。 */ company?: string; person: string; group: string; words: string[]; from: number; to: number; since: string; page: string; limit: number }
export type Found = { items: Rec[]; more: boolean; page: string; mark: string; tips: string[] }
/** 问法不对。这句话直接给 bot 看，所以抛的时候就照当时的语言写好。 */
export class BadAsk extends Error {}
export const LIMIT = 50, LIMIT_MAX = 200
/** 一段文字最长多少字，一次一共给多少字。 */
const TEXT_MAX = 3000, ALL_MAX = 60000
/** 每存一条、改一条，都记一个只增不减的号，「只取上次之后的」靠它。用时间不行：断开期间的会晚到。旧表不用改，换回上一版也照样用。 */
const LOGGED = Object.values(TOPICS).map((x) => x.table), bump = (t: string): string => `DELETE FROM changes WHERE kind='${t}' AND id=new.id; INSERT INTO changes(kind,id) VALUES('${t}',new.id);`
export const CHANGES = `CREATE TABLE IF NOT EXISTS changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, UNIQUE(kind,id));
${LOGGED.map((t) => `CREATE TRIGGER IF NOT EXISTS ${t}_new AFTER INSERT ON ${t} BEGIN ${bump(t)} END;${t === 'messages' ? '' : ` CREATE TRIGGER IF NOT EXISTS ${t}_change AFTER UPDATE ON ${t} BEGIN ${bump(t)} END;`}
CREATE TRIGGER IF NOT EXISTS ${t}_gone AFTER DELETE ON ${t} BEGIN DELETE FROM changes WHERE kind='${t}' AND id=old.id; END;
INSERT INTO changes(kind,id) SELECT '${t}',id FROM ${t} WHERE id NOT IN (SELECT id FROM changes WHERE kind='${t}') ORDER BY at;`).join('\n')}`
/** 比 clean 再严一层：会议号、入会链接也不给；写在正文和网址里的口令打成星号。 */
const ENTRY = /room_?code|online_?meeting|join|conference|(^|_)(pwd|pin)$/i
const hide = (s: string): string => s.replace(/([?&][\w-]*(?:token|ticket|secret|passw|pwd|sign|code)[\w-]*=)[^&\s"'<>)]+/gi, '$1***').replace(/((?:入会|会议|参会)\s*(?:密码|口令|凭证)\s*(?:是|为|[:：])?\s*)[\w-]+/g, '$1***')
const cut = (s: string, max = TEXT_MAX): string => { const c = [...s]; return c.length > max ? t('find.cut', { text: c.slice(0, max).join(''), n: c.length }) : s }
const plain = (s: string): string => (/<\/?(p|div|br|span|table|html|body)\b/i.test(s) ? s.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n\s*\n+/g, '\n').trim() : s)
/** 给 bot 看的一段字：去掉凭证，太长的截短。 */
export const say = (s: unknown): string => (typeof s === 'string' ? hide(cut(plain(s))) : '')
/** 这条消息里没到手的附件，一句一种。got：到手了几个。还会再试的说「还没下载好」，不再试的说「没取下来」。 */
export function absent(db: DatabaseSync, id: string, got: number): string[] {
  const x = db.prepare('SELECT files, drive FROM missed WHERE id=?').get(id) as { files: number; drive: number } | undefined, again = !!db.prepare("SELECT 1 FROM chores WHERE kind='file' AND id=?").get(id), out: string[] = []
  if (again && !x) { if (!got) out.push(notYet()) } else if (x?.files) out.push(!again ? t('find.file.failed', { n: x.files }) : got || x.drive ? t('find.file.pending', { n: x.files }) : notYet())
  if (x?.drive) out.push(t('find.file.drive', { n: x.drive })); return out
}
/** 用的时候才取：这句话跟着当时的语言走。 */
const notYet = (): string => t('find.file.notYet')
/** 详情照原样给，只去掉空的、凭证和太长的。 */
function slim(v: unknown): unknown {
  if (typeof v === 'string') return say(v); if (Array.isArray(v)) return v.map(slim); if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => !ENTRY.test(k) && x !== null && x !== '' && !(Array.isArray(x) && !x.length)).map(([k, x]) => [k, slim(x)]))
}
const parse = (s: unknown): unknown => { try { return typeof s === 'string' && s ? clean(JSON.parse(s)) : undefined } catch { return undefined } } // 自己写进去的，坏了就当没有
export const when = (ms: unknown): string | undefined => (Number(ms) > 0 ? beijing(Number(ms)).replace('T', ' ') : undefined)
const tidy = (x: Rec): Rec => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== null && v !== ''))
const like = (s: string): string => `%${s.replace(/[\\%_]/g, '\\$&')}%`
export function find(db: DatabaseSync, dir: string, q: Ask): Found {
  const topic = TOPICS[q.topic], tips: string[] = [], where = ['1=1'], v: SQLInputValue[] = [], all = (sql: string, ...a: SQLInputValue[]): Rec[] => db.prepare(sql).all(...a) as Rec[], one = (sql: string, ...a: SQLInputValue[]): Rec => all(sql, ...a)[0] ?? {}
  const and = (sql: string, ...a: SQLInputValue[]): void => { where.push(sql); v.push(...a) }, any = (ids: unknown[]): string => (ids.length ? ids.map(() => '?').join(',') : 'NULL')
  // 每个数据库有自己的号，换了账号、删了重来，旧的记号就不认了
  let own = Number(one('PRAGMA application_id').application_id); if (!own) { own = 1 + Math.floor(Math.random() * 0x7ffffffe); db.exec(`PRAGMA application_id=${own}`) }
  const name = own.toString(36), last = Number(one("SELECT seq FROM sqlite_sequence WHERE name='changes'").seq ?? 0); let top = last
  if (q.since) { const m = q.since.match(/^([0-9a-z]+)-(\d+)$/); if (!m) throw new BadAsk(t('find.since.bad')); if (m[1] !== name || Number(m[2]) > last) throw new BadAsk(t('find.since.old')); and('c.seq>?', Number(m[2])) }
  if (q.page) { const m = q.page.match(/^(\d+)-(\d+)-(\d+)$/); if (!m) throw new BadAsk(t('find.page.bad')); top = Math.min(top, Number(m[1])); and('(t.at,c.seq)<(?,?)', Number(m[2]), Number(m[3])) }
  and('c.seq<=?', top); if (q.from) and('t.at>=?', q.from); if (q.to) and('t.at<=?', q.to)
  for (const w of q.words) and(`(${topic.words.map((c) => `${c.startsWith('(') ? c : `t.${c}`} LIKE ? ESCAPE '\\'`).join(' OR ')})`, ...topic.words.map(() => like(w)))
  /** 名字一字不差的优先；没有，才找名字里带这几个字的。 */
  const pick = (rows: Rec[], col: string, want: string): Rec[] => { const same = rows.filter((r) => r[col] === want); return same.length ? same : rows }
  if (q.person) {
    const who = pick(all("SELECT id, name FROM people WHERE name LIKE ? ESCAPE '\\'", like(q.person)), 'name', q.person), mine = pick(all("SELECT id, title FROM conversations WHERE single=1 AND title LIKE ? ESCAPE '\\'", like(q.person)), 'title', q.person), names = [...new Set([...who.map((x) => x.name), ...mine.map((x) => x.title)])] as string[]
    if (!names.length) tips.push(t('find.person.none')); else if (names.length > 1) tips.push(t('find.person.many', { names: list(names.slice(0, 10)) }))
    const ids = who.map((x) => x.id as string); and(`(t.sender_id IN (${any(ids)}) OR t.conversation_id IN (${any(mine)}) OR t.conversation_id IN (SELECT s.conversation_id FROM messages s JOIN conversations sc ON sc.id=s.conversation_id AND sc.single=1 WHERE s.sender_id IN (${any(ids)})))`, ...ids, ...mine.map((x) => x.id as string), ...ids)
  }
  if (q.group) {
    const g = pick(all("SELECT id, title FROM conversations WHERE coalesce(single,0)=0 AND (title LIKE ? ESCAPE '\\' OR id=?)", like(q.group), q.group), 'title', q.group)
    if (!g.length) tips.push(t('find.group.none')); else if (g.length > 1) tips.push(t('find.group.many', { names: list(g.slice(0, 10).map((x) => x.title)) }))
    and(`t.conversation_id IN (${any(g)})`, ...g.map((x) => x.id as string))
  }
  const rows = all(`SELECT t.*, c.seq FROM ${topic.table} t JOIN changes c ON c.kind='${topic.table}' AND c.id=t.id WHERE ${where.join(' AND ')} ORDER BY t.at DESC, c.seq DESC LIMIT ${q.limit + 1}`, ...v)
  const items: Rec[] = []; let size = 0, end: Rec | undefined
  for (const r of rows.slice(0, q.limit)) { const x = show(r), n = JSON.stringify(x).length; if (items.length && size + n > ALL_MAX) break; size += n; items.push(x); end = r }
  const more = items.length < rows.length; return { items: items.reverse(), more, page: more ? `${top}-${end!.at}-${end!.seq}` : '', mark: `${name}-${top}`, tips }
  function chat(id: unknown): string {
    const c = one('SELECT title, single FROM conversations WHERE id=?', id as string); if (!c.single) return c.title ? t('find.chat.group', { title: c.title }) : t('find.chat.groupNoName')
    const other = c.title ? [c.title] : all('SELECT DISTINCT sender FROM messages WHERE conversation_id=? LIMIT 3', id as string).map((x) => x.sender).filter(Boolean); return other.length ? t('find.chat.dm', { who: list(other) }) : t('find.chat.dmNoName')
  }
  function show(r: Rec): Rec {
    const at = when(r.at), brief = (x: unknown): unknown => { const y = parse(x), f = (m: Rec): Rec => tidy({ who: m.sender, time: m.create_time, text: say(m.content) }); return Array.isArray(y) ? y.slice(0, 50).map((m) => f(m as Rec)) : y ? f(y as Rec) : undefined }
    if (q.topic === 'chats') {
      const files = all('SELECT name, file, size FROM attachments WHERE message_id=?', r.id as string).map((f) => (f.file ? { name: f.name, path: path.join(dir, String(f.file)) } : { name: f.name, note: t('find.file.big') })), no = absent(db, r.id as string, files.length)
      return tidy({ time: at, chat: chat(r.conversation_id), who: r.sender, text: say(r.text), at_me: r.at_me ? true : undefined, quoted: brief(r.quoted), forwarded: brief(r.forwarded), files: files.length || (no.length && no[0] !== notYet()) ? [...files, ...no.map((note) => ({ note }))] : no.length ? t('find.file.notYetAll') : undefined, chat_id: r.conversation_id, id: r.id })
    }
    if (q.topic === 'mails') return tidy({ time: at, mailbox: r.email, subject: say(r.subject), detail: slim(parse(r.detail)) ?? t('find.mail.noBody'), id: r.id })
    if (q.topic === 'schedules') return tidy({ changed: at, title: say(r.title), cancelled: r.change === 'eventCancelled' ? true : undefined, detail: slim(parse(r.detail)), id: r.id })
    if (q.topic === 'approvals') return tidy({ time: at, title: say(r.title), status: r.status, result: r.result, created: when(r.created), finished: when(r.finished), id: r.id })
    if (q.topic === 'todos') return tidy({ changed: at, title: say(r.subject), description: say(r.description), status: r.status, due: when(r.due), deleted: r.deleted ? true : undefined, id: r.id })
    return tidy({ time: at, title: say(r.title), status: r.status, inviter: r.inviter, invited: when(r.invited), started: when(r.started), ended: when(r.ended), id: r.id })
  }
}
