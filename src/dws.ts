// dws：钉钉官方的命令行程序，登录和 bot 用钉钉都靠它。电脑上已经有的就用那一份，不动它；没有时，人点了「下载」才下载写死的那一版，放在插件自己的文件夹里，不改 PATH。
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import type { Options } from './fields'
import { homePaths, userHome } from './home'
import { explain, type Log } from './log'
import { command, whole } from './shell'
import { forLog, inZh, m, say, Told, zhOnly, type Msg, type Text } from './text'
import { fromZip } from './unzip'
// 插件会下载的那一版 dws：版本、大小、校验值都写死在这里，不取「最新」，也不信下载时对方给的校验值。
// 校验值 2026-12-31 从 registry.npmjs.org 和 registry.npmmirror.com 各取一次，两边写的一样；六个包从两边都下载下来自己算过，也一样。换版本时照样各取一次。
export const DWS_VERSION = '1.0.74'
export type Pack = { /** npm 包的大小，字节。 */ size: number; /** 整个 npm 包的 SHA-512，十六进制，八位一组，比的时候去掉空格。 */ sha512: string }
/** 系统-架构 → 包。没列出来的，dws 没有出。 */
const PACKS: Record<string, Pack> = {
  'linux-x64': { size: 21504707, sha512: 'f872801d 00eab1fb 5f9bae18 bbdb0001 08a23ebc 3d125519 fb7e114c 0debcd60 9bf936c4 8c19f0ba 62cc3389 0a34e2f9 be7274d1 f5747e34 5de399e0 ae592006' },
  'linux-arm64': { size: 20107051, sha512: '77e1e1aa 254bcafd 28b04f9f 9f5f97c2 661e0c9e 0f26ebad bc29033b 34a38023 99a4e407 02083a18 c6fdd54e 023c411c 7f41d37e b5d2b697 a82fdbf9 d50af643' },
  'darwin-x64': { size: 20993842, sha512: '95df792a 1e93558e 0c0fce74 d50e553c e7b18a73 612eb459 880db8ab 33f4c41f 9403f6bc 80f25221 dbdbbddc 126dd19c d8e16407 0dbf8ac8 962388a0 5e99dacd' },
  'darwin-arm64': { size: 19069966, sha512: 'ba915207 069556b1 9fd1d5fe 76ad711e 5bec3520 51a04c25 819a656b 23a092bf accbd85e 987ee51d fcacda6f 19798f1a 2663e503 20e6ad74 a4baa6b8 21bc7ce2' },
  'win32-x64': { size: 26733171, sha512: '9c9d8b13 e4a62f7b 4b869795 369f5bcf f03f1a13 3da0baa9 e9332554 e24868d5 278bc53f 3bfb2d75 0d70276b 04f96fff 10106eb9 920bbb23 d27a11c1 05394f64' },
  'win32-arm64': { size: 20182943, sha512: '0a2ae766 6b7fc4bc 0041867a dc43d8fe 7bb7dac1 94f55322 30c7a136 38b60499 4fb173ca 7da3c03a 749aee91 03c45ae9 0b238a29 c1307127 914fa062 a64ae5c4' }
}
/** 换掉一个包，只给自动测试用：测试里的假包校验值不一样。 */
export const usePack = (name: string, p: Pack): (() => void) => { const was = PACKS[name]; PACKS[name] = p; return () => { if (was) PACKS[name] = was; else delete PACKS[name] } }
export const hostPack = `${process.platform}-${process.arch}`
export const packFor = (name = hostPack): Pack | null => PACKS[name] ?? null
/** 这一版 dws 自带的技能，还没装时先列给人看。装的时候以它真的写出来的为准。 */
export const DWS_SKILLS = ['aicard', 'aisearch', 'aitable', 'calendar', 'chat', 'contact', 'doc', 'drive', 'event', 'mail', 'minutes', 'misc', 'shared', 'tag', 'todo', 'wiki'].map((x) => `dingtalk-${x}`)
const WIN = process.platform === 'win32', NAMES = WIN ? ['dws.exe', 'dws.cmd'] : ['dws'], unzip = promisify(gunzip)
/** 官方安装脚本的默认位置。0.4.2 和以前，插件下载的也放在这里。 */
export const oldPlace = (): string => path.join(userHome(), '.local', 'bin', NAMES[0]!)
/** 插件下载的放在这里，只有插件自己管。不在 PATH 里，要写完整的位置才叫得到。 */
export const ownPlace = (): string => path.join(homePaths().root, 'bin', NAMES[0]!)
const usable = (f: string): boolean => { try { accessSync(f, constants.X_OK); return statSync(f).isFile() } catch { return false } } // 找不到是正常情况，由调用的人统一说
/** 统一目录的位置写错了时没有这一处，写错的事由启动检查去说。 */
const ownDir = (): string[] => { try { return [path.dirname(ownPlace())] } catch { return [] } }
/** 设置里写了的 → 能直接运行的 → 官方的默认位置 → 常见的 npm 位置（Orca 不一定把它们传给插件）→ 插件自己下载的。 */
export function findDws(custom: string): string | null {
  if (custom) return usable(custom) ? custom : null
  const nvm = path.join(userHome(), '.nvm', 'versions', 'node'); let versions: string[] = []
  try { versions = existsSync(nvm) ? readdirSync(nvm).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })) : [] } catch { /* 读不了就当没有，还有别的地方可找 */ }
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean), path.dirname(oldPlace()), ...versions.map((v) => path.join(nvm, v, 'bin')), ...['.npm-global/bin', '.volta/bin', '.local/share/pnpm', 'Library/pnpm'].map((d) => path.join(userHome(), d)), ...(WIN ? [path.join(userHome(), 'AppData', 'Roaming', 'npm')] : ['/usr/local/bin', '/opt/homebrew/bin']), ...ownDir()]
  return dirs.flatMap((d) => NAMES.map((n) => path.join(d, n))).find(usable) ?? null
}
/** 信里叫 bot 用 dws 时怎么写。bot 自己叫得到的就写 dws；插件下载的那份不在 PATH 里，设置里另指的也说不准在不在，这两种写完整的位置，带空格的包上引号。还没有 dws 时照旧写 dws。custom 是设置里的 dwsCli。 */
export function dwsForBot(cli: string | null, custom = ''): string {
  if (!cli || (!custom && !ownDir().includes(path.dirname(cli)))) return 'dws'
  return /\s/.test(cli) ? `"${cli}"` : cli
}
/** npm 装的 dws 外面套着一层 node，只管把命令转给包里的原生程序。一直开着的监听直接开那个原生程序，每个省下一层外壳的内存。别的命令一下就完，不用绕。
 *  认包里的样子才用，不照样子的、开不了的，都用原来的。每一份只说一次。 */
const natives = new Map<string, string>()
export function nativeDws(cli: string, log: Log): string {
  const had = natives.get(cli); if (had) return had; let one = cli, why = ''
  try {
    const f = realpathSync(cli), base = path.basename(f).toLowerCase(), root = base === 'dws.js' ? path.dirname(path.dirname(f)) : base === 'dws.cmd' ? path.join(path.dirname(f), 'node_modules', 'dingtalk-workspace-cli') : ''
    if (root) { const x = path.join(root, 'vendor', WIN ? 'dws.exe' : 'dws'), name = (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string }).name; if (name !== 'dingtalk-workspace-cli') why = forLog(`包名对不上（${name}）`); else if (!usable(x)) why = forLog(`包里没有能运行的 ${x}`); else one = x }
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
/** 连钉钉必须直连；dws 固定用中文，不跟界面语言走，因为有几种情况只能从它说的话里分辨。npm 装的那份要用同一个文件夹里的 node。 */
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
export const how = (cli: string, args: string[], r: Ran): string => forLog(`${cli} ${args.slice(0, Math.max(1, args.findIndex((a) => a.startsWith('-')))).join(' ')}，${r.ms}ms，${r.bad ? explain(r.bad) : `退出码 ${r.code}`}${r.signal ? `，信号 ${r.signal}` : ''}`)
export const DENIED = 'PAT_ORG_POLICY_DENIED'
/** 钉钉要先授权时怎么说。dws 有个开关能不让它自己开授权网页（DINGTALK_DWS_AGENTCODE），没有用：1.0.74 发消息时会把网址丢掉，而且授权按那个代号分开记，换了代号去授权对不上。 */
export const authText = (code: string): Msg => m(code === DENIED ? 'dws.auth.denied' : 'dws.auth.needed')
/** 同一句，马上照现在的语言写成字。交给界面的用 authText，换语言会跟着换。 */
export const authSays = (code: string): string => say(authText(code))
/** 它报错时说的：最后那一段 JSON。message 是中文的，照着认、写日志用；shown 是给人看的：dws 和钉钉的原话照原样，插件自己补的那几句是「哪一句」，跟着界面语言。
 *  server 是钉钉给的错误代号，没有就是没走到钉钉那一步；retryable 没写就是空的，不去猜；until 是它说几点以前别再试；kind 是它给的分类。 */
export function errorOf(r: Ran): { message: string; shown: Text; server: string; retryable?: boolean; until: number; kind: string } {
  const said = (message: string): { message: string; shown: Text } => ({ message, shown: message }), mine = (x: Msg): { message: string; shown: Text } => ({ message: inZh(x), shown: x })
  const own = r.err.lastIndexOf('{\n  "error"'), at = own < 0 ? r.err.lastIndexOf('\n{') + 1 : own // 等批准时超时，它接在进度那一行后面，前面没有换行
  if (r.code && !r.err.trim() && r.out.includes('"error"')) try { // 发消息这一类，出错的原因写在正常输出里，格式也不一样
    const e = (JSON.parse(r.out) as { ok?: unknown; error?: { message?: string; subtype?: string; upstream_code?: unknown; retryable?: unknown } }).error; if (e?.message) return { ...said(e.message), server: typeof e.upstream_code === 'string' ? e.upstream_code : '', ...(typeof e.retryable === 'boolean' && { retryable: e.retryable }), until: 0, kind: e.subtype ?? '' }
  } catch { /* 不是 JSON，照下面的来 */ }
  try { const x = JSON.parse(r.err.slice(at)) as { code?: unknown; error?: unknown }; if (!x.error && typeof x.code === 'string' && x.code.startsWith('PAT_')) return { ...mine(m('dws.coded', { what: authText(x.code), code: x.code })), server: x.code, retryable: false, until: 0, kind: '' } // 缺授权时又是一种写法
    const e = (x as { error?: { message?: string; server_error_code?: string; retryable?: unknown; retry_after_seconds?: unknown; next_retry_at?: string; reason?: string } }).error
    if (e?.message) return { ...said(e.message), server: e.server_error_code ?? '', ...(typeof e.retryable === 'boolean' && { retryable: e.retryable }), until: Math.max(Date.parse(e.next_retry_at ?? '') || 0, Number(e.retry_after_seconds) > 0 ? Date.now() + Number(e.retry_after_seconds) * 1000 : 0), kind: e.reason ?? '' } } catch { /* 不是 JSON，下面取最后一行 */ }
  const last = r.bad?.message ?? (r.err.trim().split('\n').at(-1)?.slice(0, 200) || null) // 系统和 dws 的原话；都没有才用插件自己的说法
  return { ...(last !== null ? said(last) : mine(r.signal ? m('dws.noReply') : m('dws.exit', { code: String(r.code) }))), server: '', until: 0, kind: '' }
}
export const reason = (r: Ran): string => errorOf(r).message
/** 命令没成，做成一个错误。message 照旧是中文的原因；原因是插件自己补的那几句时，给人看会跟着界面语言。 */
export const failure = (r: Ran): Error => { const e = errorOf(r); return typeof e.shown === 'string' ? new Error(e.message) : new Told(e.shown) }
/** 连不上网，和「网站回了错误」要分开：处理办法不一样。 */
export class Offline extends Told {}
/** 从 tar 里取一个文件。只认普通文件，名字对得上才要。 */
function untar(b: Buffer, want: (name: string) => boolean): { name: string; body: Buffer } | null {
  for (let at = 0; at + 512 <= b.length;) {
    const text = (from: number, n: number): string => b.toString('utf8', at + from, at + from + n).split('\0')[0]!.trim(), name = text(0, 100), size = parseInt(text(124, 12), 8); if (!name || !Number.isFinite(size)) return null
    if (['', '0'].includes(text(156, 1)) && want(name)) return { name, body: b.subarray(at + 512, at + 512 + size) }
    at += 512 + Math.ceil(size / 512) * 512
  }
  return null
}
/** 下载登录工具用的。what 只写进日志。 */
async function get(url: string, timeoutMs: number, what: string, log: Log, stop: AbortSignal): Promise<Buffer> {
  for (let n = 1; ; n++) {
    const t0 = Date.now(), at = new URL(url)
    try {
      const r = await fetch(url, { signal: AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]) }), body = Buffer.from(await r.arrayBuffer())
      log.say(`${what}${r.ok ? '成功' : '失败'}：${at.host}${at.pathname}，HTTP ${r.status}，${body.length} 字节，${Date.now() - t0}ms${n > 1 ? `，第 ${n} 次才成` : ''}`); if (!r.ok) throw new Told(m('dws.http', { host: at.host, status: r.status }), { cause: 'http' }); return body
    } catch (e) {
      if ((e as Error).cause === 'http' || stop.aborted) throw e
      log.say(`${what}第 ${n} 次失败：${at.host}${at.pathname}，${Date.now() - t0}ms，${explain(e)}`); if (n >= 2) throw new Offline(m('dws.download.failed'), { cause: e })
    }
  }
}
/** 从下载的包里取出登录工具。外面一层是 npm 的包；里面一层 Windows 是 zip，Linux 和 macOS 是 tar.gz。 */
export async function takeOut(pack: Buffer, file: string, log: Log): Promise<Buffer> {
  const t0 = Date.now(), none = (why: string): Told => new Told(m('dws.pack.none'), { cause: new Error(why) }); let from = forLog('安装包')
  try {
    const inner = untar(await unzip(pack), (n) => /^package\/assets\/[^/]+\.(tar\.gz|zip)$/.test(n)); if (!inner) throw none(forLog('没有 assets 里的 zip 或 tar.gz'))
    from = forLog(`${path.posix.basename(inner.name)}（${inner.body.length} 字节）`); const want = (n: string): boolean => path.posix.normalize(n) === file, got = inner.name.endsWith('.zip') ? await fromZip(inner.body, want) : untar(await unzip(inner.body), want); if (!got) throw none(forLog(`里面没有 ${file}`))
    log.say(`取出登录工具成功：从 ${from}里取出 ${file}，${got.body.length} 字节，${Date.now() - t0}ms`); return got.body
  } catch (e) { log.say(`取出登录工具失败：${from}，${Date.now() - t0}ms，${explain(e)}`); throw e }
}
/** 要下载的是什么，先给人看。这种电脑没有包就是空的。 */
export type Offer = { version: string; mb: number; from: string; place: string }
export function offer(options: Options): Offer | null { const p = packFor(); return p && { version: DWS_VERSION, mb: Math.round(p.size / 1e6), from: new URL(options.npmBase).host, place: ownPlace() } }
/** 下载写死的那一版，核对写死的校验值，放进插件自己的文件夹。对不上就什么都不写。 */
export async function installDws(options: Options, log: Log, stop: AbortSignal): Promise<string> {
  const place = ownPlace(), t0 = Date.now(), want = packFor(); if (!want) throw new Told(m('dws.pack.unsupported', { pack: hostPack }))
  const name = `dingtalk-workspace-cli-${hostPack}`, pack = await get(`${options.npmBase.replace(/\/$/, '')}/${name}/-/${name}-${DWS_VERSION}.tgz`, 180000, forLog('下载登录工具'), log, stop), sum = createHash('sha512').update(pack).digest('hex')
  if (sum !== want.sha512.replaceAll(' ', '')) { log.say(`登录工具校验不对，没有写到电脑上：${name} ${DWS_VERSION}，来自 ${options.npmBase}，应该是 ${want.size} 字节、SHA-512 ${want.sha512}，下载到的是 ${pack.length} 字节、${sum}`); throw new Told(m('dws.pack.badSum')) }
  log.say(`登录工具校验对了：${name} ${DWS_VERSION}，SHA-512 和插件里写的一样`); const bin = await takeOut(pack, NAMES[0]!, log)
  if (stop.aborted) throw new Told(m('dws.canceled'))
  const tmp = `${place}.${process.pid}.tmp`; mkdirSync(path.dirname(place), { recursive: true, mode: 0o700 })
  try { writeFileSync(tmp, bin, { mode: 0o755 }); renameSync(tmp, place) } catch (e) { rmSync(tmp, { force: true }); throw e }
  const args = ['version', '-f', 'json'], r = await runDws(place, args, 20000).done
  if (r.code !== 0) { removeDws(place, log); log.say(`登录工具装好了但运行不了，已删掉：${how(place, args, r)}，它说：${reason(r)}`); throw new Told(m('dws.unusable')) }
  log.say(`登录工具装好了：${place}，版本 ${DWS_VERSION}，一共 ${Date.now() - t0}ms`); return place
}
/** dws 运行时放在自己旁边的文件。清单是它自己写的，里面两个附带文件的内容也和清单对得上才算；认不出来的都不动。 */
function beside(dir: string, log: Log): string[] {
  const list = path.join(dir, '.dws-runtime-manifest.json'); if (!existsSync(list)) return []
  try {
    const x = JSON.parse(readFileSync(list, 'utf8')) as { owner?: string; manifest?: Record<string, unknown> }, m = x.manifest ?? {}; if (x.owner !== 'dws.runtimepayload') throw new Error(forLog('清单不是 dws 写的'))
    const mine = ['library', 'config'].flatMap((k) => { const n = String(m[k] ?? ''), f = path.join(dir, n); if (!n || path.basename(n) !== n || !existsSync(f)) return []; if (createHash('sha256').update(readFileSync(f)).digest('hex') === m[`${k}_sha256`]) return [f]; log.say(`${f} 和 dws 的清单对不上，不动它`); return [] })
    return [...mine, path.join(dir, '.dws-runtime.lock'), list]
  } catch (e) { log.say(`dws 旁边的文件认不出来，不动：${list}，${explain(e)}`); return [] }
}
/** 删掉一份 dws，连同它放在旁边的文件。Windows 上正在运行的删不掉。删掉了返回空的；没删掉返回给人看的原因。 */
export function removeDws(place: string, log: Log): Text {
  const dir = path.dirname(place); let at = place
  try {
    const more = beside(dir, log); rmSync(place); for (at of more) rmSync(at, { force: true }); at = dir
    if (place === ownPlace() && !readdirSync(dir).length) rmdirSync(dir); log.say(`删掉了 dws：${place}${more.length ? `，和它旁边的 ${more.map((f) => path.basename(f)).join('、')}` : ''}`); return ''
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? ''; log.say(`dws 没删掉：${at}，${explain(e)}`); return ['EBUSY', 'EPERM', 'ETXTBSY'].includes(code) ? m('dws.remove.busy', { at, code }) : m('dws.coded', { what: at, code: code || (e as Error).message })
  }
}
/** 官方默认位置上的那份，是不是旧版插件放的。旧版没有另外留记号，只在日志里写了放在哪、多大、什么时候：三样都对得上才算，对不上、日志已经清掉了的，都当不是。 */
export function oldDws(logs: string, log: Log): string | null {
  const place = oldPlace()
  try {
    if (!existsSync(place) || !existsSync(logs)) return null
    const s = lstatSync(place); if (!s.isFile()) return null; let size = 0, hit: { size: number; at: number } | null = null
    for (const f of readdirSync(logs).filter((x) => /^\d{4}-\d\d-\d\d\.log$/.test(x)).sort()) for (const l of readFileSync(path.join(logs, f), 'utf8').split('\n')) {
      const out = l.match(/ 取出登录工具成功：.*，(\d+) 字节，\d+ms$/); if (out) size = Number(out[1])
      if (l.includes(zhOnly(` 登录工具装好了：${place}，版本 `))) hit = { size, at: Date.parse(l.slice(0, 24)) }
    }
    const ours = !!hit && hit.size === s.size && Math.abs(s.mtimeMs - hit.at) < 60000; log.say(`${place} ${ours ? '是旧版插件放的：日志里写的位置、大小、时间都对得上' : `不当成旧版插件放的：${hit ? `日志里有，但${hit.size === s.size ? '时间' : '大小'}对不上` : '日志里没有放过它'}`}`); return ours ? place : null
  } catch (e) { log.say(`看 ${place} 是不是旧版放的，没看成，当不是：${explain(e)}`); return null }
}
