// dws：钉钉官方的命令行程序，登录和 bot 用钉钉都靠它。电脑上已经有的就用那一份，不动它；没有才下载一份，放在官方的默认位置。
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import type { Options } from './fields'
import { userHome } from './home'
import { explain, type Log } from './log'
import { command, whole } from './shell'
import { fromZip } from './unzip'
const WIN = process.platform === 'win32', NAMES = WIN ? ['dws.exe', 'dws.cmd'] : ['dws'], unzip = promisify(gunzip)
/** 官方安装脚本的默认位置。Orca 启动时会把这个文件夹放进 PATH（Windows 也是），所以 bot 直接敲 dws 就找得到。 */
export const defaultPlace = (): string => path.join(userHome(), '.local', 'bin', NAMES[0]!)
const usable = (f: string): boolean => { try { accessSync(f, constants.X_OK); return statSync(f).isFile() } catch { return false } } // 找不到是正常情况，由调用的人统一说
/** 设置里写了的 → 能直接运行的 → 默认位置 → 常见的 npm 位置（Orca 不一定把它们传给插件）。 */
export function findDws(custom: string): string | null {
  if (custom) return usable(custom) ? custom : null
  const nvm = path.join(userHome(), '.nvm', 'versions', 'node'); let versions: string[] = []
  try { versions = existsSync(nvm) ? readdirSync(nvm).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [] } catch { /* 读不了就当没有，还有别的地方可找 */ }
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean), path.dirname(defaultPlace()), ...versions.map((v) => path.join(nvm, v, 'bin')), ...['.npm-global/bin', '.volta/bin', '.local/share/pnpm', 'Library/pnpm'].map((d) => path.join(userHome(), d)), ...(WIN ? [path.join(userHome(), 'AppData', 'Roaming', 'npm')] : ['/usr/local/bin', '/opt/homebrew/bin'])]
  return dirs.flatMap((d) => NAMES.map((n) => path.join(d, n))).find(usable) ?? null
}
/** npm 装的 dws 外面套着一层 node，只管把命令转给包里的原生程序。一直开着的监听直接开那个原生程序，每个省下一层外壳的内存。别的命令一下就完，不用绕。
 *  认包里的样子才用，不照样子的、开不了的，都用原来的。每一份只说一次。 */
const natives = new Map<string, string>()
export function nativeDws(cli: string, log: Log): string {
  const had = natives.get(cli); if (had) return had; let one = cli, why = ''
  try {
    const f = realpathSync(cli), base = path.basename(f).toLowerCase(), root = base === 'dws.js' ? path.dirname(path.dirname(f)) : base === 'dws.cmd' ? path.join(path.dirname(f), 'node_modules', 'dingtalk-workspace-cli') : ''
    if (root) { const x = path.join(root, 'vendor', WIN ? 'dws.exe' : 'dws'), name = (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string }).name; if (name !== 'dingtalk-workspace-cli') why = `包名对不上（${name}）`; else if (!usable(x)) why = `包里没有能运行的 ${x}`; else one = x }
  } catch (e) { why = explain(e) }
  log.say(one !== cli ? `监听直接用包里的原生程序，不经过 node 外壳：${one}` : why ? `找不到包里的原生程序，监听照旧用 ${cli}：${why}` : `监听用的是 ${cli}，外面没有套 node`); natives.set(cli, one); return one
}
/** 直接开不了：以后都用原来的。 */
export function unfitNative(one: string, log: Log): void { for (const [cli, x] of natives) if (x === one && x !== cli) { natives.set(cli, cli); log.say(`原生程序 ${one} 直接开不了，以后改用 ${cli}`) } }
export type Ran = { code: number | null; signal: string | null; out: string; err: string; bad?: Error; ms: number }
const isPath = (k: string): boolean => k.toUpperCase() === 'PATH'
/** Windows 上这个变量常常写成 Path，拿出来的一份里认大小写，只认 PATH 会读成空的。两种都有时用 PATH。 */
export const pathOf = (env: NodeJS.ProcessEnv): string | undefined => env.PATH ?? Object.entries(env).find(([k, v]) => isPath(k) && v !== undefined)?.[1]
/** 去掉所有写法的，只留一个 PATH。两个都在的话，Windows 用哪一个说不准。 */
const withPath = (env: NodeJS.ProcessEnv, value = pathOf(env)): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(env).filter(([k]) => !isPath(k))), ...(value !== undefined && { PATH: value }) })
/** more 盖在 env 上面；more 里给了 PATH（哪种写法都算）就用它的，出来只有一个 PATH。 */
export const mergeEnv = (env: NodeJS.ProcessEnv, more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => withPath({ ...env, ...more }, pathOf(more) ?? pathOf(env))
/** 连钉钉必须直连；用中文，因为有几种情况只能从它说的话里分辨。npm 装的那份要用同一个文件夹里的 node。 */
export function dwsEnv(cli: string, from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const { ELECTRON_RUN_AS_NODE: _no, ...rest } = from; return { ...withPath(rest), PATH: [path.dirname(cli), pathOf(rest)].filter(Boolean).join(path.delimiter), DWS_PROXY: 'direct', DWS_LANG: 'zh', DWS_NO_UPDATE_CHECK: '1', NO_COLOR: '1' }
}
/** 运行一条 dws 命令，等它结束。 */
export function runDws(cli: string, args: string[], timeoutMs: number, onErr?: (all: string) => void, cwd?: string, more?: NodeJS.ProcessEnv): { child: ChildProcess; done: Promise<Ran> } {
  const t0 = Date.now(), run = command(cli, args), child = whole(spawn(run.file, run.args, { cwd, env: mergeEnv(dwsEnv(cli), more), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: timeoutMs, shell: run.shell }), run.shell)
  const done = new Promise<Ran>((ok) => {
    let out = '', err = '', bad: Error | undefined; const end = (code: number | null, signal: string | null): void => ok({ code, signal, out, err, bad, ms: Date.now() - t0 })
    child.stdout!.setEncoding('utf8').on('data', (d: string) => { out += d }); child.stderr!.setEncoding('utf8').on('data', (d: string) => { err += d; onErr?.(err) })
    child.on('error', (e) => { bad = e; if (child.pid === undefined) end(null, null) }).on('close', end)
  })
  return { child, done }
}
/** 命令怎么结束的，写进日志。不抄它的正常输出，里面可能有口令。 */
export const how = (cli: string, args: string[], r: Ran): string => `${cli} ${args.slice(0, Math.max(1, args.findIndex((a) => a.startsWith('-')))).join(' ')}，${r.ms}ms，${r.bad ? explain(r.bad) : `退出码 ${r.code}`}${r.signal ? `，信号 ${r.signal}` : ''}`
export const DENIED = 'PAT_ORG_POLICY_DENIED'
/** 钉钉要先授权时怎么说。dws 有个开关能不让它自己开授权网页（DINGTALK_DWS_AGENTCODE），没有用：1.0.74 发消息时会把网址丢掉，而且授权按那个代号分开记，换了代号去授权对不上。 */
export const authSays = (code: string): string => (code === DENIED ? '公司的钉钉不让这样做' : '钉钉要你先授权')
/** 它报错时说的：最后那一段 JSON。server 是钉钉给的错误代号，没有就是没走到钉钉那一步；retryable 没写就是空的，不去猜；until 是它说几点以前别再试；kind 是它给的分类。 */
export function errorOf(r: Ran): { message: string; server: string; retryable?: boolean; until: number; kind: string } {
  const own = r.err.lastIndexOf('{\n  "error"'), at = own < 0 ? r.err.lastIndexOf('\n{') + 1 : own // 等批准时超时，它接在进度那一行后面，前面没有换行
  if (r.code && !r.err.trim() && r.out.includes('"error"')) try { // 发消息这一类，出错的原因写在正常输出里，格式也不一样
    const e = (JSON.parse(r.out) as { ok?: unknown; error?: { message?: string; subtype?: string; upstream_code?: unknown; retryable?: unknown } }).error; if (e?.message) return { message: e.message, server: typeof e.upstream_code === 'string' ? e.upstream_code : '', ...(typeof e.retryable === 'boolean' && { retryable: e.retryable }), until: 0, kind: e.subtype ?? '' }
  } catch { /* 不是 JSON，照下面的来 */ }
  try { const x = JSON.parse(r.err.slice(at)) as { code?: unknown; error?: unknown }; if (!x.error && typeof x.code === 'string' && x.code.startsWith('PAT_')) return { message: `${authSays(x.code)}（${x.code}）`, server: x.code, retryable: false, until: 0, kind: '' } // 缺授权时又是一种写法
    const e = (x as { error?: { message?: string; server_error_code?: string; retryable?: unknown; retry_after_seconds?: unknown; next_retry_at?: string; reason?: string } }).error
    if (e?.message) return { message: e.message, server: e.server_error_code ?? '', ...(typeof e.retryable === 'boolean' && { retryable: e.retryable }), until: Math.max(Date.parse(e.next_retry_at ?? '') || 0, Number(e.retry_after_seconds) > 0 ? Date.now() + Number(e.retry_after_seconds) * 1000 : 0), kind: e.reason ?? '' } } catch { /* 不是 JSON，下面取最后一行 */ }
  return { message: r.bad?.message ?? (r.err.trim().split('\n').at(-1)?.slice(0, 200) || (r.signal ? '等太久了，没有回应' : `退出码 ${r.code}`)), server: '', until: 0, kind: '' }
}
export const reason = (r: Ran): string => errorOf(r).message
/** 连不上网，和「网站回了错误」要分开：处理办法不一样。 */
export class Offline extends Error {}
/** 从 tar 里取一个文件。只认普通文件，名字对得上才要。 */
function untar(b: Buffer, want: (name: string) => boolean): { name: string; body: Buffer } | null {
  for (let at = 0; at + 512 <= b.length;) {
    const text = (from: number, n: number): string => b.toString('utf8', at + from, at + from + n).split('\0')[0]!.trim(), name = text(0, 100), size = parseInt(text(124, 12), 8); if (!name || !Number.isFinite(size)) return null
    if (['', '0'].includes(text(156, 1)) && want(name)) return { name, body: b.subarray(at + 512, at + 512 + size) }
    at += 512 + Math.ceil(size / 512) * 512
  }
  return null
}
async function get(url: string, timeoutMs: number, what: string, log: Log, stop: AbortSignal): Promise<Buffer> {
  for (let n = 1; ; n++) {
    const t0 = Date.now(), at = new URL(url)
    try {
      const r = await fetch(url, { signal: AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]) }), body = Buffer.from(await r.arrayBuffer())
      log.say(`${what}${r.ok ? '成功' : '失败'}：${at.host}${at.pathname}，HTTP ${r.status}，${body.length} 字节，${Date.now() - t0}ms${n > 1 ? `，第 ${n} 次才成` : ''}`); if (!r.ok) throw new Error(`${at.host} 回应 HTTP ${r.status}`, { cause: 'http' }); return body
    } catch (e) {
      if ((e as Error).cause === 'http' || stop.aborted) throw e
      log.say(`${what}第 ${n} 次失败：${at.host}${at.pathname}，${Date.now() - t0}ms，${explain(e)}`); if (n >= 2) throw new Offline(`${what}失败`, { cause: e })
    }
  }
}
/** 从下载的包里取出登录工具。外面一层是 npm 的包；里面一层 Windows 是 zip，Linux 和 macOS 是 tar.gz。 */
export async function takeOut(pack: Buffer, file: string, log: Log): Promise<Buffer> {
  const t0 = Date.now(), NONE = '下载的包里没有登录工具'; let from = '安装包'
  try {
    const inner = untar(await unzip(pack), (n) => /^package\/assets\/[^/]+\.(tar\.gz|zip)$/.test(n)); if (!inner) throw new Error(NONE, { cause: new Error('没有 assets 里的 zip 或 tar.gz') })
    from = `${path.posix.basename(inner.name)}（${inner.body.length} 字节）`; const want = (n: string): boolean => path.posix.normalize(n) === file, got = inner.name.endsWith('.zip') ? await fromZip(inner.body, want) : untar(await unzip(inner.body), want); if (!got) throw new Error(NONE, { cause: new Error(`里面没有 ${file}`) })
    log.say(`取出登录工具成功：从 ${from}里取出 ${file}，${got.body.length} 字节，${Date.now() - t0}ms`); return got.body
  } catch (e) { log.say(`取出登录工具失败：${from}，${Date.now() - t0}ms，${explain(e)}`); throw e }
}
/** 从国内镜像下载，核对校验值，放到默认位置。那里已经有东西就不动，免得盖掉别人的。 */
export async function installDws(options: Options, log: Log, stop: AbortSignal): Promise<string> {
  const place = defaultPlace(), t0 = Date.now(); if (existsSync(place)) throw new Error(`${place} 已经有一份，但运行不了`)
  const meta = JSON.parse((await get(`${options.npmBase.replace(/\/$/, '')}/dingtalk-workspace-cli-${process.platform}-${process.arch}/latest`, 15000, '查登录工具的版本', log, stop)).toString()) as { version?: string; dist?: { tarball?: string; integrity?: string } }
  const { tarball = '', integrity = '' } = meta.dist ?? {}; if (!/^https:\/\//.test(tarball) && !tarball.startsWith(options.npmBase)) throw new Error('下载地址不对')
  const pack = await get(tarball, 180000, '下载登录工具', log, stop), [algo, want] = [integrity.slice(0, integrity.indexOf('-')), integrity.slice(integrity.indexOf('-') + 1)]
  if (algo !== 'sha512' || createHash(algo).update(pack).digest('base64') !== want) throw new Error('下载的登录工具校验不对，没有使用')
  const bin = await takeOut(pack, NAMES[0]!, log)
  if (stop.aborted) throw new Error('取消了')
  const tmp = `${place}.${process.pid}.tmp`; mkdirSync(path.dirname(place), { recursive: true })
  try { writeFileSync(tmp, bin, { mode: 0o755 }); renameSync(tmp, place) } catch (e) { rmSync(tmp, { force: true }); throw e }
  const args = ['version', '-f', 'json'], r = await runDws(place, args, 20000).done
  if (r.code !== 0) { rmSync(place, { force: true }); log.say(`登录工具装好了但运行不了，已删掉：${how(place, args, r)}，它说：${reason(r)}`); throw new Error('登录工具运行不了') }
  log.say(`登录工具装好了：${place}，版本 ${meta.version}，一共 ${Date.now() - t0}ms`); return place
}
/** bot 用钉钉要的技能。一个钉钉技能都没有时才装，免得盖掉别人改过的。装不成不影响登录。 */
export async function installSkills(cli: string, log: Log): Promise<void> {
  try {
    const have = [path.join(userHome(), '.agents', 'skills'), path.join(userHome(), '.claude', 'skills')].flatMap((d) => (existsSync(d) ? readdirSync(d) : [])).filter((n) => n.startsWith('dingtalk-')).length
    if (have) { log.say(`钉钉技能本来就有（${have} 个），不再装`); return }
    const args = ['skill', 'setup', '--yes'], r = await runDws(cli, args, 60000).done; log.say(`装钉钉技能${r.code === 0 ? '成功' : '失败'}：${how(cli, args, r)}${r.code === 0 ? '' : `，它说：${reason(r)}`}`)
  } catch (e) { log.say(`装钉钉技能失败：${explain(e)}`) }
}
