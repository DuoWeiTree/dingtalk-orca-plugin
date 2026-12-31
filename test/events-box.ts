// 个人事件的测试共用的：登录着的假 dws、假的进程表、直接看存成了什么样。
import { assert } from 'orca/testing'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { EventRow } from '../src/protocol'
import { beijing, inboxDir, inboxRoot, openInbox } from '../src/store/inbox'
import { SKILL } from '../src/skill'
import { box, test as base, until } from './box'
import { fakeDws, ME, OTHER, type Plan } from './dws'
import { netDown, PROC } from './help'
export const test = (name: string, fn: () => Promise<void>) => base(name, async () => { netDown(false); for (const d of ['.agents', '.claude']) rmSync(path.join(process.env.HOME!, d, 'skills', SKILL), { recursive: true, force: true }); rmSync(inboxRoot(), { recursive: true, force: true }); for (const f of readdirSync(PROC)) rmSync(path.join(PROC, f), { recursive: true }); await fn() })
export type Kind = EventRow['id']
export const IM = 'user_im_message_receive_', MSG = [IM + 'o2o_all', IM + 'group_all']; export const dirOf = (w = ME): string => inboxDir(w.corp_id, w.user_id)
/** 别的程序：在假的进程表里放一个。 */
export const rival = (cmd = `dws event consume ${IM}group_all --flatten`): void => { mkdirSync(path.join(PROC, '4321'), { recursive: true }); writeFileSync(path.join(PROC, '4321/cmdline'), cmd.replaceAll(' ', '\0')); writeFileSync(path.join(PROC, '4321/stat'), '4321 (dws) S 1 1') }
const quietLog = { say: () => {}, hideId: () => {}, hideSecret: () => {} } as never
const ONE: Record<Exclude<Kind, 'mail'>, string> = { dm: 'receive_o2o', group: 'receive_group', at: 'receive_at', calendar: 'user_calendar', stamp: 'user_oa', todo: 'user_todo', video: 'user_meeting' }
/** 一台已经在副驾驶、交给小甲、但一种都没开的电脑；new：刚装好，还没选过。 */
export async function pc(plan: Plan = {}, options = {}, how: 'pilot' | 'auto' | 'new' = 'pilot', before?: (root: string) => void) {
  if (how !== 'new') for (const w of [ME, OTHER]) { const x = await openInbox(dirOf(w), { name: w.user_name, org: w.corp_name }, quietLog); x.set('mode', how === 'auto' ? 'auto' : 'copilot'); x.set('bot', JSON.stringify({ id: 'b1', name: '小甲' })); x.set('kinds', '-'); x.close() }
  const d = fakeDws({ in: [ME], ...plan }), b = await box({ options: { dwsCli: d.cli, ...options }, before }), row = async (k: Kind) => (await b.state()).events.find((e) => e.id === k)!, is = (k: Kind, status: string) => until(`${k} 变成 ${status}`, async () => { const r = await row(k); return r.status === status && r })
  const sql = (q: string, w = ME): Record<string, unknown>[] => { const db = new DatabaseSync(path.join(dirOf(w), 'inbox.db'), { readOnly: true }); try { return db.prepare(q).all().map((x) => ({ ...x })) } finally { db.close() } }
  const set = (k: Kind, on: boolean) => b.ask('event.set', { id: k, on }), rows = (t: string, n: number) => until(`${t} 有 ${n} 行`, () => { const r = sql(`SELECT * FROM ${t}`); return r.length === n && r })
  await until('认出是谁', async () => (await b.state()).login.who); const mode = (m: string, botId = 'b1', agreed = true) => b.ask('event.mode', { mode: m, botId, agreed }), news = () => b.sent().filter((x) => x.body.includes('【主人在钉钉里收到的】'))
  return { ...b, dws: d, mode, news, row, is, sql, set, rows,
    /** 一种一种点开，不等合并。 */
    tap: async (...ks: Kind[]) => { for (const k of ks) await set(k, true); for (const k of ks) await is(k, 'on') },
    /** 打开这几种，等到分开开着的合成一个、又连上、补完：合的那一下先关后开，这时候喂的消息只能从聊天记录里补。 */
    open: async (...ks: Kind[]) => { for (const k of ks) await set(k, true); for (const k of ks) await is(k, 'on'); const n = ks.filter((k) => k !== 'mail').length; if (n > 1) { await until('合成一个，又连上了', () => { const l = d.live().filter((x) => !x.includes('user_mail')), t = b.logs(), done = t.slice(t.lastIndexOf('：连上了')); return l.length === 1 && ks.every((k) => k === 'mail' || l[0]!.includes(ONE[k])) && t.lastIndexOf('：连上了') > t.lastIndexOf('：开始，第') && ([['dm', '私聊消息'], ['group', '群消息'], ['at', '@我的消息']] as const).every(([k, name]) => !ks.includes(k) || new RegExp(`补「[^」]*${name}[^」]*」断开期间的`).test(done)) }); for (const k of ks) await is(k, 'on') } } }
}
let n = 0
export const next = (): number => ++n
export const say = (type: string, text: string, x = {}) => ({ type: IM + type, event_id: `e${++n}`, timestamp: Date.now(), event_time: Date.now(), message_id: `msg-never-log-${n}`, conversation_id: 'conv-never-log', sender: '来信人甲', sender_open_dingtalk_id: 'open-never-log', content: text, ...x })
export const old = (id: string, text: string, x = {}) => ({ openConversationId: 'conv-never-log', title: '项目群', singleChat: false, messages: [{ openMessageId: id, content: text, sender: '来信人乙', senderOpenDingTalkId: 'open-2', createTime: beijing(Date.now()).replace('T', ' '), ...x }] })
// ---------- 副驾驶的测试共用的 ----------
export const FAST = { urgentSeconds: 1 }, sql = (q: string): void => { const db = new DatabaseSync(path.join(dirOf(), 'inbox.db')); db.exec(q); db.close() }, bots = (dir: string, list: object[]): void => writeFileSync(path.join(dir, 'bots.json'), JSON.stringify({ ok: true, result: { bots: list } }))
type Pc = Awaited<ReturnType<typeof pc>>
export const news = (b: Pc, n: number) => until(`第 ${n} 封提醒`, () => b.news()[n - 1])
/** 从头到尾没有往钉钉发过东西。 */
export const silent = (b: Pc): void => { assert.deepEqual(b.d.said, []); assert.equal(b.dws.tries(), 0); assert.deepEqual(b.dws.calls().filter((l) => /messages-send|messages-reply|--yes/.test(l)), []) }
