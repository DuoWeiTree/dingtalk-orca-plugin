// 这台电脑上有没有别的程序也在收本人的钉钉消息。两个一起收，钉钉会把消息分给其中一边，两边都收不全。
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { forLog } from './text'
type Proc = { pid: number; parent: number; cmd: string }
const run = promisify(execFile)
/** 只认 dws 收聊天的那几种命令。别的事件可以同时收，不算。 */
export const listening = (cmd: string): boolean => /(^|[\s/\\"'])dws(\.exe|\.cmd|\.js)?(?=["'\s]|$)|dingtalk-workspace-cli/i.test(cmd) && (/\sevent\s+consume\s.*user_im_message_receive/.test(cmd) || /\sevent\s+\+listen-im(\s|$)/.test(cmd))
/** 命令里明写的身份，像「公司:人」。没写就是空的。 */
const named = (cmd: string): string[] => [...cmd.matchAll(/(?<=[\s"'])--profile["'^]*(?:=|\s)[\s"'^]*([^\s"'^]+)/g)].map((m) => m[1]!)
/** 算不算在和自己抢。me 是插件现在登录的「公司:人」。只有明写了、而且看得出是另一个身份的才不算：两个账号各收各的。看不出来的都算，宁可多拦。why 只进日志。 */
export function rivals(cmd: string, me: string): { counts: boolean; why: string } {
  const who = named(cmd), full = /^[^:]+:[^:]+$/
  if (!who.length) return { counts: true, why: forLog('没写是哪个账号') }
  if (!full.test(me) || !who.every((w) => full.test(w))) return { counts: true, why: forLog('看不出是哪个账号') }
  return who.includes(me) ? { counts: true, why: forLog('是同一个账号') } : { counts: false, why: forLog('是别的账号') }
}
async function all(): Promise<Proc[]> {
  if (process.platform === 'linux') {
    const root = process.env.DINGTALK_ORCA_PROC || '/proc', out: Proc[] = []
    for (const n of readdirSync(root)) if (/^\d+$/.test(n)) try { const cmd = readFileSync(path.join(root, n, 'cmdline'), 'utf8').replaceAll('\0', ' '); if (listening(cmd)) out.push({ pid: Number(n), cmd, parent: Number(readFileSync(path.join(root, n, 'stat'), 'utf8').split(') ').at(-1)!.split(' ')[1]) }) } catch { /* 刚好退出了，或者是别的用户的，看不了 */ }
    return out
  }
  if (process.platform === 'win32') { const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter \"CommandLine LIKE '%event%'\" | Select-Object ProcessId,ParentProcessId,CommandLine)"], { timeout: 20000, windowsHide: true, maxBuffer: 1 << 26 }); return (JSON.parse(stdout.trim() || '[]') as { ProcessId: number; ParentProcessId: number; CommandLine: string | null }[]).map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, cmd: p.CommandLine ?? '' })) }
  const { stdout } = await run('ps', ['-axww', '-o', 'pid=,ppid=,command='], { timeout: 10000, maxBuffer: 1 << 26 }); return stdout.split('\n').flatMap((l) => { const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/); return m ? [{ pid: Number(m[1]), parent: Number(m[2]), cmd: m[3]! }] : [] })
}
/** pids 是算数的那些程序的编号，each 是每个编号算不算、为什么。不给完整命令：里面可能有机密。查不了就抛错，由调用的人决定先不开。 */
export async function others(me: string): Promise<{ pids: number[]; each: string }> {
  const found = (await all()).filter((p) => listening(p.cmd)), mine = new Set([process.pid]); for (let i = 0; i < 3; i++) for (const p of found) if (mine.has(p.parent)) mine.add(p.pid)
  const judged = found.filter((p) => !mine.has(p.pid)).map((p) => ({ pid: p.pid, ...rivals(p.cmd, me) }))
  return { pids: judged.filter((x) => x.counts).map((x) => x.pid), each: forLog(judged.map((x) => `${x.pid} ${x.counts ? '算' : '不算'}，${x.why}`).join('；')) }

}
