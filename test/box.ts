// 收发的测试共用的一台「电脑」：假钉钉推消息 → 真的后台 → 假 Orca。
import { mockHost, mountWorker, test as base } from 'orca/testing'
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Done, Shown, State, Traffic } from '../src/protocol'
import * as worker from '../src/worker'
import { markOf } from '../src/outbox'
import { asker, BOTS, CLIENT, ding as raw, fakeDing, fakeOrca, SECRET, seen, sentTo, tmp, type Sent } from './help'
const open = new Set<() => Promise<void>>()
export const test = (name: string, fn: () => Promise<void>) => base(name, async () => { try { await fn() } finally { for (const f of open) await f() } })
export const OWNER = 'staff-000111', until = async <T>(what: string, get: () => T | Promise<T>, ms = 9000): Promise<Exclude<T, false | 0 | '' | null | undefined>> => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { const v = await get(); if (v) return v as Exclude<T, false | 0 | '' | null | undefined>; await new Promise((r) => setTimeout(r, 20)) } throw new Error(`没等到：${what}`) }
export const B = (id: string, clientId: string, botId: string, o = {}) => ({ id, robot: { clientId, name: '小甲助手' }, bot: { id: botId, name: botId === 'b1' ? '小甲' : '小乙' }, owner: { staffId: OWNER, name: '甲', boundAt: 'x' }, access: { files: 'list' }, ...o })
type Opt = { bindings?: object[]; options?: object; /** 启动以前，往设置文件夹里先放点东西。 */ before?: ((root: string) => void) | undefined }
export async function box(o: Opt = {}) {
  const dir = tmp(), root = path.join(dir, 'home'), cfg = path.join(root, 'config.json'), d = await fakeDing(), bindings = o.bindings ?? [B('x1', CLIENT, 'b1')]; mkdirSync(root); process.env.DINGTALK_ORCA_HOME = root
  writeFileSync(cfg, JSON.stringify({ version: 1, bindings, options: { apiBase: d.base, scanBase: d.base, quietSeconds: 1, orcaCli: fakeOrca(dir, BOTS), ...o.options } })); o.before?.(root)
  let secrets: Record<string, string> = Object.fromEntries((bindings as { id: string }[]).map((b) => [`robot.clientSecret.${b.id}`, SECRET]))
  const start = () => { const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, secrets }); return mountWorker(worker, { host }).then((w) => ({ host, w })) }
  let on = await start()
  const b = {
    dir, root, d, sent: () => sentTo(dir),
    /** 操作的结果、后台给的情况，都照中文写成字再给测试，和面板收到以后一样；rawState 是没写成字的原样，看英文时用。 */
    ask: async (n: string, i?: unknown) => seen(await asker(() => on.w.request as never)(n, i) as Done), state: async () => seen(await b.rawState()), rawState: () => on.w.request('state.get') as Promise<State>,
    live: async (id = 'x1'): Promise<Shown<Traffic> | null | undefined> => (await b.state()).rows.find((r) => r.connection?.id === id)?.connection?.live, up: (n = 1) => until('连上钉钉', () => d.live.size === n), push: (text: string, x = {}) => d.push(raw(d.base, text, x)),
    command: (id: string) => on.w.command(id),
    letter: (n = 1): Promise<Sent> => until(`第 ${n} 封信`, () => b.sent()[n - 1]), said: (n = 1) => until(`钉钉里第 ${n} 句`, () => d.said[n - 1]), config: () => JSON.parse(readFileSync(cfg, 'utf8')), respond: (m: string, x: unknown) => on.host.respond(m, x), secrets: () => on.host.data().secrets as Record<string, string>,
    logs: () => [...on.w.logs, ...readdirSync(path.join(root, 'logs')).map((f) => readFileSync(path.join(root, 'logs', f), 'utf8'))].join('\n'), stop: async () => { secrets = { ...b.secrets() }; await on.w.deactivate() }, start: async () => { on = await start() },
    close: async () => { open.delete(b.close); await on.w.deactivate(); d.close() }
  }
  open.add(b.close); await b.up((bindings as object[]).length); return b
}
export const quiet = (ms = 1600) => new Promise((r) => setTimeout(r, ms))
/** 假 bot 的文件夹，和文件夹外面的一个文件。 */
export function folder(dir: string, id = 'b1'): string {
  const f = path.join(dir, 'bot'); for (const d of ['out', 'memory', 'skills', '.claude']) mkdirSync(path.join(f, d), { recursive: true })
  writeFileSync(path.join(f, 'bot.json'), JSON.stringify({ id })); for (const [n, c] of [['out/图.png', 'PNG'], ['out/表.xlsx', 'XLSX'], ['SOUL.md', 's'], ['memory/a.pdf', 'm'], ['skills/b.zip', 'k'], ['.claude/c.pdf', 'c'], ['out/x.txt', 't'], ['out/空.pdf', '']]) writeFileSync(path.join(f, n!), c!)
  writeFileSync(path.join(dir, 'secret.pdf'), 'OUTSIDE'); symlinkSync(path.join(dir, 'secret.pdf'), path.join(f, 'out/link.pdf')); symlinkSync(dir, path.join(f, 'out/up')); symlinkSync(path.join(f, 'memory/a.pdf'), path.join(f, 'out/note.pdf')); symlinkSync(path.join(f, 'out/表.xlsx'), path.join(f, 'out/same.xlsx')); return f
}
export const tagOf = (s: Sent): string => s.body.match(/\[\[DINGTALK-FILE-(\w+):/)![1]!
export const mark = (s: Sent, f: string): string => markOf(tagOf(s), f)
