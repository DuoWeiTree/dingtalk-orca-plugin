// 用使用者平时的浏览器打开一个网页。打不开就返回 false，由面板改用 Orca 自带的「打开网页」（那个会多问一句）。
import { spawn } from 'node:child_process'
import { explain, type Log } from './log'
type Ran = { code: number | null; out: string; bad?: Error; slow: boolean }
/** 跑一个系统命令。到时间还没结束的不杀：有的浏览器会一直占着打开它的命令。 */
function run(cmd: string, args: string[], env: NodeJS.ProcessEnv, ms: number, keep: boolean): Promise<Ran> {
  return new Promise((done) => {
    let out = ''; const c = spawn(cmd, args, { env, stdio: ['ignore', keep ? 'pipe' : 'ignore', 'ignore'], detached: !keep, windowsHide: true }), t = setTimeout(() => { if (keep) c.kill(); done({ code: null, out, slow: true }) }, ms)
    c.stdout?.setEncoding('utf8').on('data', (d: string) => { out += d })
    c.on('error', (bad) => { clearTimeout(t); done({ code: null, out, bad, slow: false }) }).on('close', (code) => { clearTimeout(t); done({ code, out, slow: false }) }); if (!keep) c.unref()
  })
}
const SCREEN = ['DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE']
/** 让启动的程序不知道屏幕在哪，它就弹不出东西。 */
export const NO_SCREEN: NodeJS.ProcessEnv = Object.fromEntries(SCREEN.map((k) => [k, undefined]))
/** Orca 不把「屏幕在哪」传给插件，Linux 上没有它就打不开浏览器，所以问系统要。只取这几项，别的不看也不记。 */
export async function screen(log: Log): Promise<NodeJS.ProcessEnv> {
  if (process.platform === 'darwin' || process.platform === 'win32') return {}
  const mine = Object.fromEntries(SCREEN.flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : []))); if (mine.DISPLAY || mine.WAYLAND_DISPLAY) return mine
  const t0 = Date.now(), r = await run('systemctl', ['--user', 'show-environment'], process.env, 3000, true)
  const got = Object.fromEntries(r.out.split('\n').map((l) => l.match(/^(\w+)=([^\s$'"]+)$/)).filter((m) => m && SCREEN.includes(m[1]!)).map((m) => [m![1]!, m![2]!]))
  if (!got.DISPLAY && !got.WAYLAND_DISPLAY) log.say(`问不到屏幕在哪，打不开浏览器：systemctl show-environment，${Date.now() - t0}ms，${r.slow ? '3 秒没回应' : r.bad ? explain(r.bad) : `退出码 ${r.code}`}`)
  return got
}
/** what 写进日志；网址里可能有口令，不记。 */
export async function openUrl(url: string, what: string, log: Log): Promise<boolean> {
  const { ELECTRON_RUN_AS_NODE: _no, ...env } = process.env, t0 = Date.now(), linux = process.platform !== 'darwin' && process.platform !== 'win32'
  if (linux) { const s = await screen(log); if (!s.DISPLAY && !s.WAYLAND_DISPLAY) return false; Object.assign(env, s) }
  const [cmd, ...args] = linux ? ['xdg-open'] : process.platform === 'darwin' ? ['open'] : ['rundll32', 'url.dll,FileProtocolHandler'], r = await run(cmd!, [...args, url], env, 3000, false), ok = r.slow || r.code === 0
  log.say(`打开浏览器${ok ? '成功' : '失败'}：${what}，${cmd}，${Date.now() - t0}ms，${r.bad ? explain(r.bad) : r.slow ? '命令还在跑，当作打开了' : `退出码 ${r.code}`}`); return ok
}
