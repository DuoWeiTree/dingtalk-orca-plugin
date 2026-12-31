// 还没交给 bot 的：收到时和内容一起存下，所以插件重启、Orca 重开后接着交，不会漏。交到了就删。
import type { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { t, zhOnly } from '../text'
import { absent, say, when } from './find'
/** alert 是要马上告诉主人的一句话，写在 note 里。 */
export type Sort = 'dm' | 'at' | 'group' | 'mail' | 'calendar' | 'stamp' | 'todo' | 'video' | 'alert'
/** came 是到本机的时间；late：断开期间的，后来才补上。 */
export type Wait = { id: string; kind: Sort; object: string; conv: string; came: number; late: boolean; note: string }
/** 交的时候要写的：在哪、谁、什么时候、说了什么。 */
export type Line = { at: number; who: string; text: string; files: string[] }
export type Place = { title: string; single: boolean }
type Rec = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
export function createPending(db: DatabaseSync, dir: string) {
  const run = (sql: string, ...a: (string | number)[]): void => { db.prepare(sql).run(...a) }, one = (sql: string, ...a: (string | number)[]): Rec => (db.prepare(sql).get(...a) ?? {}) as Rec
  const add = (kind: Sort, object: string, conv: string, late: boolean, note = ''): void => run("INSERT INTO pending(id,kind,object,conversation_id,came,late,note) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET came=CASE WHEN taken=0 THEN came ELSE excluded.came END, taken=0", `${kind === 'dm' || kind === 'at' || kind === 'group' ? 'chat' : kind}:${object}`, kind, object, conv, Date.now(), late ? 1 : 0, note)
  return {
    /** 一条聊天。@ 我的会从「群消息」再来一次：还没交的，改成 @ 我的；交过的不再交。 */
    message(id: string, kind: Sort, conv: string, late: boolean, fresh: boolean): void { if (fresh) add(kind, id, conv, late); else run("UPDATE pending SET kind='at' WHERE id=? AND kind='group' AND taken=0", `chat:${id}`) },
    /** 审批、待办这些：没交的不重复排，交的时候写当时最新的样子；交过的又有变动，再交一次。 */
    object(kind: Sort, id: string): void { add(kind, id, '', false) },
    alert(id: string, note: string): void { add('alert', id, '', false, note) },
    all: (): Wait[] => (db.prepare('SELECT id, kind, object, conversation_id conv, came, late, note FROM pending WHERE taken=0 ORDER BY came, rowid').all() as Rec[]).map((r) => ({ ...r, late: !!r.late }) as Wait),
    /** 正在交：这时又有变动的会重新排上，不会被下面的「交到了」删掉。 */
    take(ids: string[]): void { for (const id of ids) run('UPDATE pending SET taken=1 WHERE id=?', id) },
    done(ids: string[]): void { for (const id of ids) run('DELETE FROM pending WHERE id=? AND taken=1', id) },
    /** 没交成，或者交到一半停下了：放回去。 */
    back(): void { run('UPDATE pending SET taken=0') },
    /** 主人自己发的，不该排着。返回去掉了几条。 */
    drop: (me: string): number => Number(db.prepare("DELETE FROM pending WHERE kind IN ('dm','at','group') AND object IN (SELECT id FROM messages WHERE sender_id=?)").run(me).changes),
    /** 以前的「有一条带 AI 标记的消息，用你的名义发……」，不再交。返回去掉了几条。 */
    sweep: (): number => Number(db.prepare(zhOnly("DELETE FROM pending WHERE kind='alert' AND note LIKE '%有一条带 AI 标记的消息，用你的名义发%不是插件发的'")).run().changes),
    /** 不用交了。 */
    skip(id: string): void { run('DELETE FROM pending WHERE id=? AND taken=0', id) },
    clear(): void { run('DELETE FROM pending'); run('DELETE FROM letters') },
    place(conv: string): Place { const c = one('SELECT title, single FROM conversations WHERE id=?', conv); return { title: str(c.title), single: !!c.single } },
    /** 单聊的对方是谁：不是主人自己的那一个。 */
    peer: (conv: string, me: string): string => str(one("SELECT sender_id FROM messages WHERE conversation_id=? AND sender_id<>'' AND sender_id<>? ORDER BY at DESC LIMIT 1", conv, me).sender_id),
    /** 这个时候以后，主人自己在这个会话里说了几句。 */
    mine: (conv: string, me: string, since: number): number => (me ? Number(one('SELECT count(*) n FROM messages WHERE conversation_id=? AND sender_id=? AND at>?', conv, me, since).n) : 0),
    /** 交的时候写进信里的一行：照交的那一刻的语言写。 */
    line(w: Wait): Line {
      const { kind, object: id } = w
      if (kind === 'alert') return { at: w.came, who: '', text: w.note, files: [] }
      if (kind === 'dm' || kind === 'at' || kind === 'group') {
        const m = one('SELECT at, sender, text FROM messages WHERE id=?', id), files = (db.prepare('SELECT name, file FROM attachments WHERE message_id=?').all(id) as Rec[]).map((f) => (f.file ? t('pending.file.here', { name: str(f.name), path: path.join(dir, str(f.file)) }) : t('pending.file.big', { name: str(f.name) })))
        return { at: Number(m.at ?? w.came), who: str(m.sender), text: say(m.text), files: [...files, ...absent(db, id, files.length)] }
      }
      const named = (v: unknown): string => say(v) || t('pending.noTitle')
      const [r, text] = ((): [Rec, string] => {
        if (kind === 'mail') { const m = one('SELECT at, subject FROM mails WHERE id=?', id); return [m, t('pending.mail', { title: named(m.subject) })] }
        if (kind === 'calendar') { const s = one('SELECT at, title, change FROM schedules WHERE id=?', id); return [s, t(s.change === 'eventCancelled' ? 'pending.calendar.cancelled' : s.change === 'eventCreated' ? 'pending.calendar.created' : 'pending.calendar.changed', { title: named(s.title) })] }
        if (kind === 'stamp') { const a = one('SELECT at, title, status, result FROM approvals WHERE id=?', id); return [a, [a.status, a.result].filter(Boolean).reduce((all: string, x) => t('pending.and', { a: all, b: say(x) }), t('pending.stamp', { title: say(a.title) }))] }
        if (kind === 'todo') { const d = one('SELECT at, subject, due, deleted FROM todos WHERE id=?', id), due = when(d.due); return [d, t(d.deleted ? 'pending.todo.deleted' : due ? 'pending.todo.due' : 'pending.todo', { title: say(d.subject), due })] }
        const v = one('SELECT at, title, inviter, started FROM meetings WHERE id=?', id); return [v, t(v.started ? 'pending.meeting.started' : v.inviter ? 'pending.meeting.invited' : 'pending.meeting', { title: say(v.title), who: say(v.inviter) })]
      })()
      return { at: Number(r.at ?? w.came), who: '', text, files: [] }
    }
  }
}
export type Pending = ReturnType<typeof createPending>
