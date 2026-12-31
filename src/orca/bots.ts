// 问 Orca 有哪些 bot、某个 bot 的文件夹在哪。只读。
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { explain, type Log } from '../log'
import { forLog, m, told, type Text } from '../text'
import { ask } from './cli'
/** server：bot 在哪台配对的电脑上；空的就是这台。别的电脑上的 bot 也会列出来，但在这里查不了、也连不了。 */
export type Bot = { id: string; name: string; paused: boolean; server: string }
export type Bots = { ok: true; bots: Bot[] } | { ok: false; why: Text }

/** 别的电脑没给名字时用的记号：只用来分清「不在这台」，给人看的时候换成「别的电脑」那一句。 */
export const OTHER = '?'
export async function listBots(custom: string, log: Log, timeoutMs = 15000, quiet = false): Promise<Bots> {
  const r = await ask(['bot', 'list'], forLog('列 bot '), { custom, log, timeoutMs, quiet }, ({ bots }) => {
    if (!Array.isArray(bots)) throw told('orca.noBotList')
    return (bots as (Partial<Omit<Bot, 'server'>> & { server?: { name?: unknown } | null })[]).filter((b) => typeof b?.id === 'string' && typeof b.name === 'string').map((b) => ({ id: b.id!, name: b.name!, paused: b.paused === true, server: b.server ? (typeof b.server.name === 'string' && b.server.name) || OTHER : '' }))
  })
  return r.ok ? { ok: true, bots: r.value } : { ok: false, why: r.why }
}
/** 这个 bot 自己的文件夹在哪。按名字问 Orca，再看里面 bot.json 的编号对不对，免得同名的别的文件夹混进来。 */
export async function botFolder(custom: string, bot: { id: string; name: string }, log: Log, timeoutMs = 15000): Promise<{ ok: true; dir: string } | { ok: false; why: Text }> {
  const r = await ask(['worktree', 'show', '--worktree', `name:${bot.name}`], forLog('查 bot 的文件夹'), { custom, log, timeoutMs }, ({ worktree }) => { const p = (worktree as { path?: unknown } | undefined)?.path; if (typeof p !== 'string' || !path.isAbsolute(p)) throw told('orca.noPlace'); return p })
  if (!r.ok) return { ok: false, why: r.why }
  try { if ((JSON.parse(await readFile(path.join(r.value, 'bot.json'), 'utf8')) as { id?: unknown } | null)?.id === bot.id) return { ok: true, dir: r.value }; log.say('查到的文件夹里，bot.json 写的不是这个 bot') } catch (e) { log.say(`查到的文件夹里，bot.json 读不出来：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) }
  return { ok: false, why: m('orca.wrongFolder') }
}
