// 本人收到的消息、邮件、日程这些，存在这台电脑上。每个钉钉账号一个文件夹：一个数据库、附件，和写明是谁的小文件。只有本人能读。
import { createHash } from 'node:crypto'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { userHome } from '../home'
import { explain, type Log } from '../log'
import { writePrivate } from './files'
import { CHANGES, find, type Ask, type Found } from './find'
import { createPending, type Sort } from './pending'
import { HELPER, NEAR, type Chat, type Letter } from '../same'
import { forLog, m as said, Told } from '../text'
/** 所有账号的都在这下面。放在 dws 自己的文件夹旁边，它登录、退出、升级都不会动这里。 */
export const inboxRoot = (): string => path.join(process.env.DWS_CONFIG_DIR || path.join(userHome(), '.dws'), 'orca-dingtalk')
const hash = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16)
/** 一个账号的代号，也是它那个文件夹的名字。 */
export const accountKey = (corpId: string, userId: string): string => hash(`${corpId}:${userId}`)
export const inboxDir = (corpId: string, userId: string): string => path.join(inboxRoot(), accountKey(corpId, userId))
const DB = 'inbox.db', VERSION = 1, DAY = 86400000
/** 原样留着、出错时核对用的，只留这么多天。 */
const RAW_DAYS = 30
/** 对象各一张表。at 是钉钉说的时间，新的盖旧的；detail 是另外查到的详情。raw 是收到的每一条的留痕；chores 是还要再查一次的；missed 是一条消息里没取下来的附件有几个，drive 是其中的钉盘文件；pending 是还没交给 bot 的，交到了就删；letters 是由这一家提醒的邮件，交了也留着，用来认「邮箱助手」说的是不是同一封。 */
const TABLES = `
CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, at INTEGER NOT NULL, name TEXT);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT, single INTEGER);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, at INTEGER NOT NULL, conversation_id TEXT, sender_id TEXT, sender TEXT, text TEXT, at_me INTEGER NOT NULL DEFAULT 0, quoted TEXT, forwarded TEXT, filled INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages(conversation_id, at); CREATE INDEX IF NOT EXISTS messages_sender ON messages(sender_id, at); CREATE INDEX IF NOT EXISTS messages_at ON messages(at);
CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY, at INTEGER NOT NULL, message_id TEXT NOT NULL, name TEXT, file TEXT, size INTEGER);
CREATE TABLE IF NOT EXISTS missed(id TEXT PRIMARY KEY, at INTEGER NOT NULL, files INTEGER NOT NULL, drive INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mails(id TEXT PRIMARY KEY, at INTEGER NOT NULL, email TEXT, subject TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS schedules(id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT, change TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT, status TEXT, result TEXT, process_code TEXT, created INTEGER, finished INTEGER);
CREATE TABLE IF NOT EXISTS todos(id TEXT PRIMARY KEY, at INTEGER NOT NULL, subject TEXT, description TEXT, status INTEGER, due INTEGER, creator_id TEXT, executor_ids TEXT, deleted INTEGER);
CREATE TABLE IF NOT EXISTS meetings(id TEXT PRIMARY KEY, at INTEGER NOT NULL, title TEXT, room_code TEXT, status TEXT, inviter TEXT, invited INTEGER, started INTEGER, ended INTEGER);
CREATE TABLE IF NOT EXISTS raw(id TEXT PRIMARY KEY, at INTEGER NOT NULL, type TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chores(kind TEXT NOT NULL, id TEXT NOT NULL, arg TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next INTEGER NOT NULL, PRIMARY KEY(kind, id));
CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY, kind TEXT NOT NULL, object TEXT NOT NULL, conversation_id TEXT NOT NULL, came INTEGER NOT NULL, late INTEGER NOT NULL, note TEXT NOT NULL, taken INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS letters(id TEXT PRIMARY KEY, at INTEGER NOT NULL, titled INTEGER NOT NULL DEFAULT 0, chat TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);`
const AGED = ['people', 'conversations', 'messages', 'attachments', 'missed', 'mails', 'schedules', 'approvals', 'todos', 'meetings'] as const
/** 消息里写着能下载的编号，dws 会照着去取。 */
const FILE = /(fileId|mediaId|resourceId)\s*[:=]/, FILES = new RegExp(FILE, 'g')
/** 钉盘文件的预览链接，不是聊天附件。里面的 fileId 是另一种编号，dws 拿它取不下来，再试也一样。`&` 可能写成 `&amp;`。 */
const DRIVE = /dingtalk:\/\/dingtalkclient\/page\/yunpan\?[^\s)]*?\bfileId=(\d+)[^\s)]*/gi
type Table = 'people' | 'conversations' | 'mails' | 'schedules' | 'approvals' | 'todos' | 'meetings'
export type Rec = Record<string, unknown>
class Odd extends Error {}
export type Chore = { kind: 'file' | 'mail' | 'schedule' | 'group'; id: string; arg: string; tries: number }
/** 入会凭证、口令这类，存之前去掉。会议邀请里带着 sdk_token，拿到它就能进会。 */
const SECRET = /^sdk|token|secret|credential|passw|ticket|access_?key/i
export const clean = (v: unknown): unknown => (Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET.test(k)).map(([k, x]) => [k, clean(x)])) : v)
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''), num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0)
/** 钉钉写的时间不带时区，都是北京时间。 */
export const beijing = (ms: number): string => new Date(ms + 8 * 3600000).toISOString().slice(0, 19)
export const fromBeijing = (s: string): number => Date.parse(`${s.replace(' ', 'T')}+08:00`) || 0
/** 在查到的详情里找一个名字，不管套了几层：各版本的 dws 套法不一样。 */
function dig(v: unknown, names: string[]): string {
  if (!v || typeof v !== 'object') return ''
  for (const n of names) { const x = (v as Rec)[n]; if (typeof x === 'string' && x) return x }
  for (const x of Object.values(v)) { const y = dig(x, names); if (y) return y } return ''
}
/** 谁发的，用来看是不是自己、是不是本机的机器人。 */
export type Sender = { single: boolean | null; conv: string; senderId: string; sender: string; text: string; /** 是断开以后从聊天记录里补的。 */ filled: boolean }
/** 交给 bot 的非聊天事件是哪一种。有人进会、会议结束不用说。 */
const sortOf = (type: string): Sort | '' => (/^user_mail/.test(type) ? 'mail' : /^user_calendar/.test(type) ? 'calendar' : /^user_oa/.test(type) ? 'stamp' : /^user_todo/.test(type) ? 'todo' : /_(invited|started)$/.test(type) ? 'video' : '')
/** 日志里怎么叫这几种。 */
const NAMES: Partial<Record<Sort, string>> = { mail: forLog('邮件'), calendar: forLog('日历'), stamp: forLog('审批'), todo: forLog('待办'), video: forLog('会议') }
/** 一条聊天。 */
export type Msg = { id: string; at: number; conv: string; single: boolean | null; title: string; senderId: string; sender: string; text: string; me: boolean; quoted?: unknown; forwarded?: unknown; filled: boolean }
/** 这个库里有没有同一条：编号一样，或者都是私聊、人和内容一样、相差不到 1 秒。gap 是差多少毫秒，编号一样就是 0。 */
export function same(db: DatabaseSync, m: Msg): { id: string; gap: number } | null {
  if (db.prepare('SELECT 1 FROM messages WHERE id=?').get(m.id)) return { id: m.id, gap: 0 }; if (!m.single || !m.text || !m.sender) return null
  const x = db.prepare('SELECT m.id, m.at FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.single=1 AND m.sender=? AND m.text=? AND abs(m.at-?)<1000 LIMIT 1').get(m.sender, m.text, m.at) as { id: string; at: number } | undefined; return x ? { id: x.id, gap: Math.max(1, Math.abs(x.at - m.at)) } : null
}
let Sqlite: typeof DatabaseSync | null = null
/** 只读着打开一家存下的。已经打开过别的一家才能用。 */
export function peek(dir: string): DatabaseSync { if (!Sqlite) throw new Error(forLog('数据库的程序还没载入')); return new Sqlite(path.join(dir, DB), { readOnly: true }) }
export type Inbox = Awaited<ReturnType<typeof openInbox>>
export const hasInbox = (dir: string): boolean => existsSync(path.join(dir, DB))
export async function openInbox(dir: string, whose: { name: string; org: string }, log: Log) {
  const { DatabaseSync: Database } = await import('node:sqlite'), f = path.join(dir, DB), files = path.join(dir, 'attachments'); Sqlite = Database
  for (const d of [inboxRoot(), dir, files]) { mkdirSync(d, { recursive: true, mode: 0o700 }); if (process.platform !== 'win32') chmodSync(d, 0o700) }
  closeSync(openSync(f, 'a', 0o600)); if (process.platform !== 'win32') chmodSync(f, 0o600) // 先建好空文件：数据库旁边的临时文件会照它的权限来
  const db: DatabaseSync = new Database(f)
  try {
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000'); const v = num((db.prepare('PRAGMA user_version').get() as Rec).user_version); if (v > VERSION) throw new Told(said('inbox.newer')) // 会写到界面上：「存个人事件的文件打不开：……」
    db.exec(`BEGIN; ${TABLES} ${CHANGES} INSERT OR IGNORE INTO chores(kind,id,arg,next) SELECT 'group',id,'',${Date.now()} FROM conversations WHERE single=0 AND title IS NULL; PRAGMA user_version=${VERSION}; COMMIT`); writePrivate(path.join(dir, 'whose.json'), JSON.stringify(whose, null, 2) + '\n')
  } catch (e) { db.close(); throw e }
  const run = (sql: string, ...a: SQLInputValue[]): number => Number(db.prepare(sql).run(...a).changes)
  /** 记一个对象。钉钉送来的先后不一定对：新的盖旧的，旧的只补空着的。空的不写。 */
  function put(table: Table, id: string, at: number, x: Rec): void {
    const got = Object.entries(x).filter((e): e is [string, SQLInputValue] => e[1] !== undefined && e[1] !== null && e[1] !== ''), old = db.prepare(`SELECT at FROM ${table} WHERE id=?`).get(id) as { at: number } | undefined
    if (!old) { run(`INSERT INTO ${table}(id,at${got.map(([k]) => ',' + k).join('')}) VALUES(?,?${',?'.repeat(got.length)})`, id, at, ...got.map(([, v]) => v)); return }
    const newer = at >= old.at; run(`UPDATE ${table} SET at=max(at,?)${got.map(([k]) => (newer ? `,${k}=?` : `,${k}=coalesce(${k},?)`)).join('')} WHERE id=?`, at, ...got.map(([, v]) => v), id)
  }
  const chore = (kind: Chore['kind'], id: string, arg = ''): void => { run('INSERT OR IGNORE INTO chores(kind,id,arg,next) VALUES(?,?,?,?)', kind, id, arg, Date.now()) }
  /** 别家来问过没有同一条。 */
  let twin: ((m: Msg) => string) | null = null
  /** 这件事别家已经提醒过没有，是的话返回是哪家；没有就算这一家提醒的。 */
  let already: ((what: string, at: number) => string) | null = null
  /** 补来的这一条，退出了的那家已经提醒过没有。 */
  let told: ((m: Msg) => boolean) | null = null
  const pending = createPending(db, dir)
  /** 要不要交给 bot。空的就是只存；返回的是不交的原因。 */
  let judge: ((m: Sender) => string) | null = null
  /** 同一条可能来两三次：全部消息里一次、@我 里一次、补的时候又一次。只存一份，@ 过就记着。 */
  function message(m: Msg): boolean {
    const fresh = !db.prepare('SELECT 1 FROM messages WHERE id=?').get(m.id), met = !m.conv || !!db.prepare('SELECT 1 FROM conversations WHERE id=?').get(m.conv), json = (v: unknown): string | null => (v ? JSON.stringify(clean(v)) : null)
    run('INSERT INTO messages(id,at,conversation_id,sender_id,sender,text,at_me,quoted,forwarded,filled) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET at_me=max(at_me,excluded.at_me)', m.id, m.at, m.conv, m.senderId, m.sender, m.text, m.me ? 1 : 0, json(m.quoted), json(m.forwarded), m.filled ? 1 : 0)
    if (m.conv) put('conversations', m.conv, m.at, { title: m.title, ...(m.single !== null && { single: m.single ? 1 : 0 }) }); if (m.senderId) put('people', m.senderId, m.at, { name: m.sender })
    if (!met && m.single === false && !m.title) chore('group', m.conv) // 送来的群消息不带群名，头一次见到就去查一次
    if (fresh && FILE.test(m.text)) chore('file', m.id)
    if (judge && (fresh || m.me)) { const why = fresh ? judge(m) : ''; if (!why && !(fresh && m.filled && told?.(m))) pending.message(m.id, m.me ? 'at' : m.single ? 'dm' : 'group', m.conv, m.filled, fresh) } return fresh
  }
  /** 主人自己说的不算重复，两边都要存：全自动靠它知道主人已经自己回了。 */
  const repeated = (m: Msg): boolean => { if (!twin || db.prepare('SELECT 1 FROM messages WHERE id=?').get(m.id)) return false; const me = (db.prepare("SELECT v FROM meta WHERE k='me'").get() as { v: string } | undefined)?.v; if (m.senderId ? m.senderId === me : m.sender === whose.name) return false; const why = twin(m); if (why) log.say(why); return !!why }
  const raw = (type: string, id: string, at: number, r: Rec): boolean => run('INSERT OR IGNORE INTO raw(id,at,type,body) VALUES(?,?,?,?)', `${type}:${id}`, at, type, JSON.stringify(clean(r))) > 0
  function one(r: Rec): boolean {
    const type = str(r.type), at = num(r.event_time) || num(r.timestamp) || Date.now(), im = type.startsWith('user_im_message_receive'), id = im ? str(r.message_id) : str(r.biz_id) || str(r.event_id)
    const object = str(im ? r.message_id : /^user_mail/.test(type) ? r.message_id : /^user_calendar/.test(type) ? r.calendar_event_id : /^user_oa/.test(type) ? r.process_instance_id : /^user_todo/.test(type) ? r.task_id : r.room_id || r.biz_id); if (!object || r.projection_error) throw new Odd(forLog(`少了要紧的字段${r.projection_error ? `（${str(r.projection_error)}）` : ''}`))
    const m: Msg | null = im ? { id: object, at, conv: str(r.conversation_id), single: type.includes('o2o') ? true : /group|_at$/.test(type) ? false : null, title: '', senderId: str(r.sender_open_dingtalk_id), sender: str(r.sender), text: str(r.content), me: type.endsWith('_at'), quoted: r.quoted_message, forwarded: r.forward_messages, filled: false } : null; if (m && repeated(m)) return false
    if (!raw(type, id, at, r)) return false
    if (m) message(m)
    else if (/^user_mail/.test(type)) { put('mails', object, at, { email: str(r.email) }); chore('mail', object, str(r.email)) }
    else if (/^user_calendar/.test(type)) { const c = str(r.change_type); put('schedules', object, at, { change: c }); if (c !== 'eventCancelled') { run("DELETE FROM chores WHERE kind='schedule' AND id=?", object); chore('schedule', object, str(r.calendar_id)) } }
    else if (/^user_oa/.test(type)) put('approvals', object, at, { title: str(r.title), status: str(r.status), result: str(r.result), process_code: str(r.process_code), created: num(r.create_time) || null, finished: num(r.finish_time) || null })
    else if (/^user_todo/.test(type)) put('todos', object, at, { subject: str(r.subject), description: str(r.description), status: r.status_stage === undefined || r.status_stage === null ? null : num(r.status_stage), due: num(r.plan_finish_date) || null, creator_id: str(r.creator_id), executor_ids: Array.isArray(r.executor_ids) ? JSON.stringify(r.executor_ids) : null, deleted: type.endsWith('_delete') ? 1 : null })
    else put('meetings', object, at, { title: str(r.title), room_code: str(r.room_code), status: str(r.status), inviter: str(r.inviter_nick_name), invited: num(r.invite_time) || null, started: num(r.started_time) || null, ended: num(r.end_time) || null })
    if (judge && !im) { const k = sortOf(type), w = k && already?.(`${type}:${object}:${hash(JSON.stringify([r.change_type, r.status, r.result, r.status_stage, r.subject, r.description, r.plan_finish_date]))}`, k === 'mail' ? 0 : at) /* 一封信只来一次，两家送到的时间差多少都是它 */; if (w) log.say(`${NAMES[k]}：同一件事${w}已经提醒了，存下，不再提醒`); else if (k) { pending.object(k, object); if (k === 'mail') run('INSERT OR IGNORE INTO letters(id,at) VALUES(?,?)', object, at) } }
    return true
  }
  const whole = <T>(job: () => T): T => { db.exec('BEGIN'); try { const r = job(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e } }
  const folder = (messageId: string): string => path.join(files, hash(messageId))
  return {
    dir, pending,
    /** 开始、停止把新来的排进「要交给 bot 的」。 */
    judge(f: ((m: Sender) => string) | null): void { judge = f },
    /** 存之前先问一声别家。 */
    twin(f: (m: Msg) => string): void { twin = f },
    /** 交给 bot 之前先问一声别家：审批、日程这些，两家各来一次的只提醒一次。 */
    already(f: (what: string, at: number) => string): void { already = f },
    /** 这一条我这里有没有。 */
    has: (m: Msg): { gap: number } | null => same(db, m),
    /** 补来的，交给 bot 之前先问一声：退出了的那家提醒过没有。 */
    told(f: (m: Msg) => boolean): void { told = f },
    /** 别家收到同一条，说是 @ 了主人的。 */
    met(id: string): void { if (run('UPDATE messages SET at_me=1 WHERE id=? AND at_me=0', id)) pending.message(id, 'at', '', false, false) },
    /** 以前会报「谁带着 AI 标记用主人的名义发了」，现在不报了。留下的收干净：排着没交的不再交，记着的不再用。 */
    sweep(): void {
      const n = pending.sweep(), a = this.get('alert'); let m = 0; try { m = num((JSON.parse(a || '{}') as Rec).n) } catch (e) { log.say(`以前记着的提醒数读不出来，照样清掉：${explain(e)}`) }
      for (const k of ['alert', 'seen', 'began', 'audited']) this.set(k, ''); if (n || a) log.say(`清掉以前留下的「带 AI 标记」提醒：没交的 ${n} 条，面板上写着的 ${m} 条`)
    },
    get: (k: string): string => (db.prepare('SELECT v FROM meta WHERE k=?').get(k) as { v: string } | undefined)?.v ?? '',
    set(k: string, v: string): void { if (v) run('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v); else run('DELETE FROM meta WHERE k=?', k) },
    /** 主人自己在消息里的编号。核对过的才给，没认准就是空的。 */
    self(): string { return this.get('me.ok') ? this.get('me') : '' },
    /** 收到过的里面，用这个名字发言的有哪些编号，新的在前。 */
    named: (name: string): string[] => (db.prepare("SELECT sender_id id FROM messages WHERE sender=? AND sender_id<>'' GROUP BY sender_id ORDER BY max(at) DESC LIMIT 20").all(name) as { id: string }[]).map((r) => r.id),
    /** 存一条事件。返回是不是新的；缺了要紧的字段，留下原文再抛错，以后还查得到。 */
    save(r: Rec): boolean { try { return whole(() => one(r)) } catch (e) { if (e instanceof Odd) { raw(str(r.type), str(r.event_id) || str(r.biz_id) || String(Date.now()), Date.now(), r); e.message += forLog('，只留了原文') } throw e } },
    /** 存一批从聊天记录里翻出来的，返回一共几条、几条是新的。me：都是 @ 我的。want：私聊、群消息只开了一种时，另一种不存。 */
    fill: (out: Rec, me: boolean, want: (single: boolean | null) => boolean): { all: number; fresh: number } => whole(() => {
      const list = (out.result as Rec | undefined)?.conversationMessagesList; if (!Array.isArray(list)) throw new Error(forLog('回应里没有聊天记录'))
; let all = 0, fresh = 0
      for (const c of list as Rec[]) for (const m of (Array.isArray(c.messages) ? c.messages : []) as Rec[]) {
        const id = str(m.openMessageId) || str(m.messageId), one = m.singleChat ?? c.singleChat; if (!id || !want(typeof one === 'boolean' ? one : null)) continue; all++
        const x: Msg = { id, at: fromBeijing(str(m.createTime)) || Date.now(), conv: str(m.openConversationId) || str(c.openConversationId), single: typeof one === 'boolean' ? one : null, title: str(c.title), senderId: str(m.senderOpenDingTalkId), sender: str(m.sender), text: str(m.content) || str(m.text), me, filled: true }; if (!repeated(x) && message(x)) fresh++
      } return { all, fresh }
    }),
    next: (): Chore | undefined => db.prepare("SELECT kind,id,arg,tries FROM chores WHERE next<=? ORDER BY kind='group', next LIMIT 1").get(Date.now()) as Chore | undefined,
    done(c: Chore): void { run('DELETE FROM chores WHERE kind=? AND id=?', c.kind, c.id) },
    later(c: Chore, ms: number): void { run('UPDATE chores SET tries=tries+1, next=? WHERE kind=? AND id=?', Date.now() + ms, c.kind, c.id) },
    /** 查到的群名。 */
    title(id: string, x: unknown): boolean { const t = dig(x, ['title', 'conversationTitle', 'groupName']); if (t) run('UPDATE conversations SET title=coalesce(title,?) WHERE id=?', t, id); return !!t },
    /** 给 bot 查。 */
    find: (q: Ask): Found => find(db, dir, q),
    /** 返回里面有没有标题。 */
    detail(c: Chore, x: unknown): boolean { const [t, col, names] = c.kind === 'mail' ? ['mails', 'subject', ['subject']] as const : ['schedules', 'title', ['summary', 'title', 'subject']] as const, title = dig(x, [...names]); run(`UPDATE ${t} SET detail=?, ${col}=coalesce(nullif(?,''),${col}) WHERE id=?`, JSON.stringify(clean(x)), title, c.id); if (title && c.kind === 'mail') run('UPDATE letters SET titled=? WHERE id=? AND titled=0', Date.now(), c.id); return !!title },
    /** 「邮箱助手」发来的这一条；不是它发的就是空的。 */
    helper(messageId: string): Omit<Chat, 'came'> | null { const m = db.prepare('SELECT id, at, text FROM messages WHERE id=? AND trim(sender)=?').get(messageId, HELPER) as Rec | undefined; return m ? { id: str(m.id), at: num(m.at), text: str(m.text) } : null },
    /** 这个时间前后，由这一家提醒的邮件。 */
    letters: (at: number): Letter[] => (db.prepare("SELECT l.id, m.at, coalesce(m.subject,'') subject, l.titled, l.chat, (SELECT tries FROM chores c WHERE c.kind='mail' AND c.id=l.id) tries FROM letters l JOIN mails m ON m.id=l.id WHERE abs(m.at-?)<=?").all(at, NEAR) as Rec[]).map((r) => ({ ...r }) as Letter),
    /** 这封信抵掉了一条私聊，不能再抵别的。 */
    claim(mail: string, chat: string): void { run('UPDATE letters SET chat=? WHERE id=?', chat, mail) },
    /** 收下一个下载好的附件，挪到这条消息自己的文件夹里。太大的不留，只记名字和大小。 */
    keep(messageId: string, from: string, max: number): 'kept' | 'big' {
      const name = path.basename(from), size = statSync(from).size, big = size > max, to = path.join(folder(messageId), name); if (!big) { mkdirSync(folder(messageId), { recursive: true, mode: 0o700 }); chmodSync(from, 0o600); renameSync(from, to) }
      const at = (db.prepare('SELECT at FROM messages WHERE id=?').get(messageId) as { at: number } | undefined)?.at ?? Date.now(); run('INSERT OR REPLACE INTO attachments(id,at,message_id,name,file,size) VALUES(?,?,?,?,?,?)', `${messageId}/${name}`, at, messageId, name, big ? null : path.relative(dir, to), size); return big ? 'big' : 'kept'
    },
    /** 没取下来的里面，几个是钉盘文件、几个是别的，记下来给 bot 说。fails 是 dws 说的每一个；没说是哪个的，消息里又只有钉盘链接，就算钉盘的。null 是整个没取成，不知道缺哪些，照消息里写的数。 */
    miss(messageId: string, fails: unknown[] | null): { files: number; drive: number } {
      const m = db.prepare('SELECT at, text FROM messages WHERE id=?').get(messageId) as { at: number; text: string } | undefined, t = m?.text ?? '', ids = new Set([...t.matchAll(DRIVE)].map((x) => x[1]!)), others = t.replace(DRIVE, '').match(FILES)?.length ?? 0
      const drive = fails ? fails.filter((f) => { const s = JSON.stringify(f); return ids.size > 0 && (!others || [...ids].some((id) => new RegExp(`(?<!\\d)${id}(?!\\d)`).test(s))) }).length : ids.size, files = fails ? fails.length - drive : others || (drive ? 0 : 1)
      if (files + drive) run('INSERT OR REPLACE INTO missed(id,at,files,drive) VALUES(?,?,?,?)', messageId, m?.at ?? Date.now(), files, drive); else run('DELETE FROM missed WHERE id=?', messageId); return { files, drive }
    },
    /** 不再试了。前面记过缺几个的，照那次的。 */
    giveUp(messageId: string): void { if (!db.prepare('SELECT 1 FROM missed WHERE id=?').get(messageId)) this.miss(messageId, null) },
    /** 清掉过期的。 */
    trim(days: number): void {
      const until = Date.now() - days * DAY, old = db.prepare('SELECT DISTINCT message_id FROM attachments WHERE at<?').all(until) as { message_id: string }[]; for (const x of old) rmSync(folder(x.message_id), { recursive: true, force: true })
      const n = whole(() => AGED.reduce((s, t) => s + run(`DELETE FROM ${t} WHERE at<?`, until), 0) + run('DELETE FROM raw WHERE at<?', Date.now() - Math.min(RAW_DAYS, days) * DAY)); run('DELETE FROM letters WHERE at<?', until); if (n) log.say(`清掉过期的个人事件 ${n} 条，附件 ${old.length} 份`)
    },
    count: (table: string, where = '1=1'): number => num((db.prepare(`SELECT count(*) n FROM ${table} WHERE ${where}`).get() as Rec).n), all: (sql: string): Rec[] => db.prepare(sql).all() as Rec[],
    close(): void { try { db.close() } catch (e) { log.say(`个人事件的数据库没关好：${explain(e)}`) } }
  }
}
/** 所有账号的开关都关掉，下次谁登录都不会自己开始收。收到的东西不动。 */
export async function switchOff(log: Log): Promise<void> {
  const root = inboxRoot(); if (!existsSync(root)) return; const { DatabaseSync: Database } = await import('node:sqlite')
  for (const d of readdirSync(root)) { const f = path.join(root, d, DB); if (!existsSync(f)) continue; const db = new Database(f); try { db.exec('DELETE FROM meta') } finally { db.close() } log.say('关掉了一个账号的个人事件开关') }
}
