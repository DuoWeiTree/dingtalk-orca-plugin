// 用使用者平时的浏览器打开一个网页。打不开就返回 false，由面板改用 Orca 自带的「打开网页」（那个会多问一句）。
import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { dwsEnv, nativeDws } from './dws'
import { explain, type Log } from './log'
import { forLog } from './text'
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
/** 在屏幕前开得了网页没有。 */
export const seesScreen = (env: NodeJS.ProcessEnv): boolean => process.platform === 'darwin' || process.platform === 'win32' || !!(env.DISPLAY || env.WAYLAND_DISPLAY)
/** 这一次运行 dws，怎么都开不了网页。dws 缺授权时自己开授权网页，是照 PATH 去找系统的程序：Linux 是 xdg-open，macOS 是 open，Windows 是 rundll32；开不了它也不报错，照样把「缺授权」返回来。
 *  所以只给这一个进程换 PATH：Linux、macOS 前面加一个文件夹，里面同名的什么都不做；Windows 只留一个空文件夹，它就找不到。dws 自己的「不开网页」设置（pat browser-policy）会写进 ~/.dws，连 bot 平时用也改了，所以不用。
 *  挡不住就返回 null，这时不要自己去读。 */
export function noBrowser(cli: string, dir: string, log: Log, win = process.platform === 'win32'): { cli: string; env: NodeJS.ProcessEnv } | null {
  const no = (why: string): null => { log.say(`挡不住 dws 自己开网页，没人点就不去读：${why}`); return null }
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (win) { // 只留空文件夹就找不到 node 了，所以要直接开原生程序
      const one = nativeDws(cli, log); if (!/\.exe$/i.test(one)) return no(forLog(`找不到原生程序，只有 ${one}`)); if (readdirSync(dir).length) return no(forLog(`${dir} 里有别的东西`)); return { cli: one, env: { ...NO_SCREEN, PATH: dir } }
    }
    for (const n of ['xdg-open', 'open']) { const f = path.join(dir, n); if (!existsSync(f)) writeFileSync(f, '#!/bin/sh\nexit 0\n', { mode: 0o700 }); accessSync(f, constants.X_OK) } // 所在的盘不让运行程序时，会跳过它去找真的，所以要看一眼
    return { cli, env: { ...NO_SCREEN, PATH: [dir, dwsEnv(cli).PATH].filter(Boolean).join(path.delimiter) } }
  } catch (e) { return no(explain(e)) }
}
/** 人自己点的：告诉它屏幕在哪，让它开得了网页。Windows 上变量名常常写成 Path，照原样拿过来，不然找不到系统的程序。 */
export async function withBrowser(cli: string, log: Log): Promise<NodeJS.ProcessEnv> {
  const env = await screen(log); if (process.platform !== 'win32') return env
  return { ...env, PATH: dwsEnv(cli).PATH }
}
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
