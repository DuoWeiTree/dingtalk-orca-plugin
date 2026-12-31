// 运行 Orca 的命令。每次都记：哪条命令、多久、怎么失败的。
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import path from 'node:path'
import { explain, type Log } from '../log'
import { command } from '../shell'
import { forLog, inZh, m, told, whyOf, type Text } from '../text'

/** 找 Orca 的命令：配置里写了就用它，否则找 Orca 自己放的那份，再找 PATH。 */
export function findOrca(custom: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | null {
  // Linux 上不找「orca」：那常常是系统自带的读屏软件
  const names = platform === 'win32' ? ['orca.exe', 'orca.cmd'] : platform === 'darwin' ? ['orca-ide', 'orca'] : ['orca-ide']
  const dirs = [env.ORCA_USER_DATA_PATH && path.join(env.ORCA_USER_DATA_PATH, 'linux-orca-cli-shim'), ...(env.PATH ?? '').split(path.delimiter)].filter((d): d is string => !!d)
  const usable = (f: string) => { try { accessSync(f, constants.X_OK); return statSync(f).isFile() } catch { return false } } // 找不到是正常情况，由调用的人统一说
  return custom ? (usable(custom) ? custom : null) : dirs.flatMap((d) => names.map((n) => path.join(d, n))).find(usable) ?? null
}
/** code 是 Orca 给的错误代号；none 表示能确定这次什么都没做成，可以放心再来一次。why 里 Orca 的原话照抄，插件自己的那几句跟界面语言走。 */
export type Asked<T> = { ok: true; value: T } | { ok: false; why: Text; code: string; none: boolean }
/** 只有这几种错误能确定没发出去。别的一律当「不确定」。 */
const NOTHING_DONE = new Set(['bot_chat_not_found', 'bot_not_found', 'terminal_handle_stale', 'terminal_not_found', 'no_active_sender_terminal', 'selector_not_found'])
export type AskOptions = { custom: string; log: Log; timeoutMs: number; input?: string; /** 成功时不写日志，给反复问的命令用。 */ quiet?: boolean }

/** 运行一条 Orca 命令，返回 result。失败的原因写进日志，也给一句能给人看的话。 */
export async function ask<T>(args: string[], what: string, o: AskOptions, pick: (result: Record<string, unknown>) => T): Promise<Asked<T>> {
  const { log, custom, timeoutMs } = o, cli = findOrca(custom)
  if (!cli) { const why = custom ? m('orca.badCli', { path: custom }) : m('orca.noCli'); log.say(`${what}失败：${inZh(why)}`); return { ok: false, why, code: 'no_cli', none: true } }
  // 不带外面终端的身份，免得用错发信人
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE' && !/^ORCA_(TERMINAL|PANE|TAB|WORKTREE|SESSION|AGENT)/.test(k)))
  const t0 = Date.now(), r = await new Promise<{ code: number | null; signal: string | null; out: string; err: string; bad?: Error }>((done) => {
    const run = command(cli, [...args, '--environment', 'local', '--json']), c = spawn(run.file, run.args, { env, stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, timeout: timeoutMs, shell: run.shell })
    let out = '', err = '', bad: Error | undefined
    c.stdout!.setEncoding('utf8').on('data', (d) => { out += d }); c.stderr!.setEncoding('utf8').on('data', (d) => { err += d })
    c.stdin?.on('error', (e) => { log.say(`${what}：正文没写进命令：${explain(e)}`) }).end(o.input)
    c.on('error', (e) => { bad = e; if (c.pid === undefined) done({ code: null, signal: null, out, err, bad }) }); c.on('close', (code, signal) => done({ code, signal, out, err, bad }))
  }), how = forLog(`${cli} ${args.slice(0, 2).join(' ')}，${Date.now() - t0}ms，退出码 ${r.code}${r.signal ? `，信号 ${r.signal}` : ''}`)
  let code = '', none = !!r.bad && r.code === null && !r.signal
  try {
    if (r.bad) throw r.bad
    if (r.signal) throw told('orca.timeout', { n: timeoutMs / 1000 })
    const j = JSON.parse(r.out) as { ok?: boolean; error?: { code?: string; message?: string; data?: { effectsApplied?: unknown } }; result?: Record<string, unknown> }
    if (r.code !== 0 || !j.ok) { code = j.error?.code ?? ''; none = j.error?.data?.effectsApplied === false || NOTHING_DONE.has(code); throw j.error?.message ? new Error(`${code} ${j.error.message}`.trim()) : told(code ? 'orca.noReasonCode' : 'orca.noReason', { code }) }
    const value = pick(j.result ?? {}); if (!o.quiet) log.say(`${what}成功：${how}`); return { ok: true, value }
  } catch (e) {
    // 正常的输出里可能有工具的启动参数，所以只在 Orca 报错时才抄它说的话
    log.say(`${what}失败：${how}，${explain(e)}，它说：${r.err.slice(0, 300)}`); const why = whyOf(e); return { ok: false, why: e instanceof SyntaxError ? m('orca.unreadable') : typeof why === 'string' ? log.mask(why) : why, code, none }
  }
}
