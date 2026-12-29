// 个人事件的测试共用的：登录着的假 dws、假的进程表、直接看存成了什么样。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { EventRow } from '../src/protocol'
import { beijing, inboxDir, inboxRoot } from '../src/store/inbox'
import { box, test as base, until } from './box'
import { fakeDws, ME, type Plan } from './dws'
import { netDown, PROC } from './help'
export const test = (name: string, fn: () => Promise<void>) => base(name, async () => { netDown(false); rmSync(inboxRoot(), { recursive: true, force: true }); for (const f of readdirSync(PROC)) rmSync(path.join(PROC, f), { recursive: true }); await fn() })
export type Kind = EventRow['id']
export const IM = 'user_im_message_receive_', MSG = [IM + 'o2o_all', IM + 'group_all']; export const dirOf = (w = ME): string => inboxDir(w.corp_id, w.user_id)
/** 别的程序：在假的进程表里放一个。 */
export const rival = (cmd = `dws event consume ${IM}group_all --flatten`): void => { mkdirSync(path.join(PROC, '4321')); writeFileSync(path.join(PROC, '4321/cmdline'), cmd.replaceAll(' ', '\0')); writeFileSync(path.join(PROC, '4321/stat'), '4321 (dws) S 1 1') }
export async function pc(plan: Plan = {}, options = {}) {
  const d = fakeDws({ in: [ME], ...plan }), b = await box({ options: { dwsCli: d.cli, ...options } }), row = async (k: Kind) => (await b.state()).events.find((e) => e.id === k)!, is = (k: Kind, status: string) => until(`${k} 变成 ${status}`, async () => { const r = await row(k); return r.status === status && r })
  const sql = (q: string, w = ME): Record<string, unknown>[] => { const db = new DatabaseSync(path.join(dirOf(w), 'inbox.db'), { readOnly: true }); try { return db.prepare(q).all().map((x) => ({ ...x })) } finally { db.close() } }
  const set = (k: Kind, on: boolean) => b.ask('event.set', { id: k, on }), rows = (t: string, n: number) => until(`${t} 有 ${n} 行`, () => { const r = sql(`SELECT * FROM ${t}`); return r.length === n && r })
  await until('认出是谁', async () => (await b.state()).login.who); return { ...b, dws: d, row, is, sql, set, rows, open: async (...ks: Kind[]) => { for (const k of ks) await set(k, true); for (const k of ks) await is(k, 'on') } }
}
let n = 0
export const next = (): number => ++n
export const say = (type: string, text: string, x = {}) => ({ type: IM + type, event_id: `e${++n}`, timestamp: Date.now(), event_time: Date.now(), message_id: `msg-never-log-${n}`, conversation_id: 'conv-never-log', sender: '来信人甲', sender_open_dingtalk_id: 'open-never-log', content: text, ...x })
export const old = (id: string, text: string, x = {}) => ({ openConversationId: 'conv-never-log', title: '项目群', singleChat: false, messages: [{ openMessageId: id, content: text, sender: '来信人乙', senderOpenDingTalkId: 'open-2', createTime: beijing(Date.now()).replace('T', ' '), ...x }] })
