// 插件为什么重启：每次启动记一笔（Orca 的进程号、插件文件的样子），下次启动时和上一次比。
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { explain } from './log'
import { writePrivate } from './store/files'
import { forLog } from './text'
type Files = Record<string, string>
/** dir：插件从哪个文件夹载入。换了文件夹，逐个比文件没有意义。 */
type Run = { dir?: string; at: number; orca: number; files: Files; /** 停完的时间。 */ stopped: number; crash: string; /** Orca 叫它停的时间，和它的进程编号。0.4.0 和以前没记。 */ asked?: number; pid?: number }
const SKIP = new Set(['.git', '.orca', 'node_modules']), MANY = 5000
/** 每个文件的大小、修改时间、内容的指纹。Orca 看着整个文件夹，任何文件变了都会重启插件。只看时间分不出「改了」和「重新装了一遍」。 */
export function snapshot(root: string): Files {
  const out: Files = {}; let n = 0
  const walk = (dir: string): void => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (SKIP.has(e.name) || n >= MANY) continue; const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) { n++; const s = statSync(f); out[path.relative(root, f)] = `${s.size}-${Math.round(s.mtimeMs)}-${createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 12)}` } } }
  walk(root); return out
}
/** 比两次的文件。0.3.3 和以前没记内容，大小一样时说不准改没改，算 unsure。 */
function compare(a: Files, b: Files): string {
  const changed: string[] = []; let same = 0, moved = 0, unsure = 0
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k]; if (x === y) { same++; continue }
    const [size, time, sum] = (x ?? '').split('-'), [size2, time2, sum2] = (y ?? '').split('-')
    if (!x || !y || size !== size2 || (sum && sum2 && sum !== sum2)) changed.push(k); else if (time === time2) same++; else if (sum && sum2) moved++; else unsure++
  }
  const again = !same && moved + unsure > 0 // 一个没动的都没有：整个文件夹重新放过
  if (changed.length) return forLog(`插件的文件改了 ${changed.length} 个：${changed.slice(0, 3).join('、')}${changed.length > 3 ? ' 等' : ''}${again ? '，别的也都重新放过，像是装了另一版' : ''}`)
  if (!moved && !unsure) return ''
  return forLog(again ? `插件的文件全都重新放过，${unsure ? '大小没变' : '内容没变'}，像是重新装的` : `插件有 ${moved + unsure} 个文件重新存过，${unsure ? '大小没变，内容变没变看不出来' : '内容没变'}`)
}
/** 这次为什么启动，只写进日志。alive：旧的一份这时候还在。Orca 重新载入时，新的一份可能先开始，旧的还没停完，那不算没有正常停下。 */
export const whyStarted = (old: Run | null, now: Pick<Run, 'dir' | 'at' | 'orca' | 'files'>, alive = false): string => forLog(started(old, now, alive))
function started(old: Run | null, now: Pick<Run, 'dir' | 'at' | 'orca' | 'files'>, alive: boolean): string {
  if (!old) return forLog('没有上次的记录，当作第一次启动')
  const files = compare(old.files, now.files), end0 = old.stopped || old.asked || 0, sec = Math.max(0, Math.round((now.at - end0) / 1000)), fine = !!end0 || alive
  const end = forLog(old.stopped ? `上次是正常停下的，隔了 ${sec} 秒` : old.asked ? `上次是正常停下的，${sec} 秒前开始停，${alive ? '还在收尾' : '收尾没做完'}` : alive ? '上次那一份还没停下' : '上次没有正常停下')
  const moved = old.dir && now.dir && old.dir !== now.dir ? forLog(`插件换了一个文件夹：从 ${old.dir} 换到 ${now.dir}`) : ''
  if (old.crash) return forLog(`上次插件自己出错退出了：${old.crash}${(moved || files) && `；${moved || files}`}`)
  if (old.orca !== now.orca) return forLog(`Orca 重新打开了（${end}）${(moved || files) && `；期间${moved || files}`}`)
  if (moved) return forLog(`${moved}（${end}）`)
  if (files) return forLog(`${files}，Orca 重新载入了它（${end}）`)
  return forLog(fine ? `Orca 没重开，文件也没变，是有人停用又启用，或点了重新载入（${end}）` : '上次没有正常停下，Orca 没重开，文件也没变：多半是插件的进程被强行结束了')
}
const living = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }
/** 开一笔新的。返回这次启动的原因，和停下、出错时要叫的两个函数。 */
export function beginRun(file: string, root: string, say: (s: string) => void): { why: string; asked(): void; stopped(): void; crashed(e: unknown): void } {
  let old: Run | null = null, files: Files = {}
  try { if (existsSync(file)) old = JSON.parse(readFileSync(file, 'utf8')) as Run } catch (e) { say(`上次启动的记录读不出来：${explain(e)}`) }
  try { files = snapshot(root) } catch (e) { say(`看不了插件自己的文件，这次分不出是不是文件改了：${explain(e)}`); files = old?.files ?? {} }
  const now: Run = { dir: path.resolve(root), at: Date.now(), orca: process.ppid, files, stopped: 0, crash: '', pid: process.pid }
  const keep = (): void => { try { writePrivate(file, JSON.stringify(now)) } catch (e) { say(`这次启动没记下来，下次说不出为什么重启：${explain(e)}`) } }
  /** 重新载入时，旧的一份可能比新的晚停一点点。记录已经是新的一份写的，就不去盖掉，不然下次说不对为什么启动。 */
  const mine = (what: string): boolean => { if (!existsSync(file)) return true; try { const at = (JSON.parse(readFileSync(file, 'utf8')) as Run).at; if (at === now.at) return true; say(`${what}没有记到上次启动的记录里：那已经是另一次启动写的`); return false } catch (e) { say(`${what}没有记下来，记录读不出来：${explain(e)}`); return false } }
  const why = whyStarted(old && typeof old === 'object' && old.files ? old : null, now, !!old?.pid && old.pid !== process.pid && living(old.pid)); keep()
  return { why, /** 一开始停就记：Orca 最多等两秒，收尾慢了会来不及记停完。 */ asked() { now.asked = Date.now(); if (mine(forLog('这次开始停'))) keep() }, stopped() { now.stopped = Date.now(); if (mine(forLog('这次停下'))) keep() }, crashed(e) { now.crash = explain(e).slice(0, 400); if (mine(forLog('这次出错'))) keep() } }
}
