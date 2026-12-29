// 这台电脑上有没有别的程序也在收本人的钉钉消息。两个一起收，钉钉会把消息分给其中一边，两边都收不全。
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
type Proc = { pid: number; parent: number; cmd: string }
const run = promisify(execFile)
/** 只认 dws 收聊天的那几种命令。别的事件可以同时收，不算。 */
export const listening = (cmd: string): boolean => /(^|[\s/\\"'])dws(\.exe|\.cmd|\.js)?(?=["'\s]|$)|dingtalk-workspace-cli/i.test(cmd) && (/\sevent\s+consume\s.*user_im_message_receive/.test(cmd) || /\sevent\s+\+listen-im(\s|$)/.test(cmd))
async function all(): Promise<Proc[]> {
  if (process.platform === 'linux') {
    const root = process.env.DINGTALK_ORCA_PROC || '/proc', out: Proc[] = []
    for (const n of readdirSync(root)) if (/^\d+$/.test(n)) try { const cmd = readFileSync(path.join(root, n, 'cmdline'), 'utf8').replaceAll('\0', ' '); if (listening(cmd)) out.push({ pid: Number(n), cmd, parent: Number(readFileSync(path.join(root, n, 'stat'), 'utf8').split(') ').at(-1)!.split(' ')[1]) }) } catch { /* 刚好退出了，或者是别的用户的，看不了 */ }
    return out
  }
  if (process.platform === 'win32') { const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter \"CommandLine LIKE '%event%'\" | Select-Object ProcessId,ParentProcessId,CommandLine)"], { timeout: 20000, windowsHide: true, maxBuffer: 1 << 26 }); return (JSON.parse(stdout.trim() || '[]') as { ProcessId: number; ParentProcessId: number; CommandLine: string | null }[]).map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, cmd: p.CommandLine ?? '' })) }
  const { stdout } = await run('ps', ['-axww', '-o', 'pid=,ppid=,command='], { timeout: 10000, maxBuffer: 1 << 26 }); return stdout.split('\n').flatMap((l) => { const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/); return m ? [{ pid: Number(m[1]), parent: Number(m[2]), cmd: m[3]! }] : [] })
}
/** 返回那些程序的编号。只给编号，不给完整命令：里面可能有机密。查不了就抛错，由调用的人决定先不开。 */
export async function others(): Promise<number[]> {
  const found = (await all()).filter((p) => listening(p.cmd)), mine = new Set([process.pid]); for (let i = 0; i < 3; i++) for (const p of found) if (mine.has(p.parent)) mine.add(p.pid)
  return found.filter((p) => !mine.has(p.pid)).map((p) => p.pid)
}
