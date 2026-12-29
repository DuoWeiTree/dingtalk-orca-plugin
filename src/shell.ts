// Windows 上 npm 装的程序是 .cmd，只能交给系统的命令行去跑。命令行会自己拆空格、认 & 和 %，所以每一段都要包好：路径和时间里有空格，消息里什么字都可能有。
import { spawn, type ChildProcess } from 'node:child_process'
/** 返回 spawn 要的程序、参数和选项。不是 .cmd 就原样。 */
export function command(file: string, args: string[]): { file: string; args: string[]; shell: boolean } {
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args, shell: false }
  const wrap = (s: string): string => `"${s.replace(/[\r\n]+/g, ' ').replace(/(\\*)"/g, '$1$1""').replace(/(\\+)$/, '$1$1').replaceAll('%', '%%cd:~,%')}"` // 最后这个换法，命令行读完以后还是一个 %
  return { file: wrap(file), args: args.map((a) => (/^[\w+@:=./,-]+$/.test(a) ? a : wrap(a))), shell: true }
}
/** 隔着命令行跑的，直接停只停得掉命令行自己，里面的程序会留下。改成连它开的一起停。 */
export function whole<T extends ChildProcess>(c: T, shell: boolean): T {
  if (!shell || process.platform !== 'win32') return c; const kill = c.kill.bind(c)
  c.kill = (sig) => { if (c.pid === undefined || c.exitCode !== null) return kill(sig); spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => { kill(sig) }); return true }; return c
}
