// 插件为什么重启：每次启动记一笔（Orca 的进程号、插件文件的样子），下次启动时和上一次比。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { explain } from './log'
import { writePrivate } from './store/files'
type Files = Record<string, string>
/** dir：插件从哪个文件夹载入。换了文件夹，逐个比文件没有意义。 */
type Run = { dir?: string; at: number; orca: number; files: Files; stopped: number; crash: string }
const SKIP = new Set(['.git', '.orca', 'node_modules']), MANY = 5000
/** 每个文件的大小和修改时间。Orca 看着整个文件夹，任何文件变了都会重启插件。 */
export function snapshot(root: string): Files {
  const out: Files = {}; let n = 0
  const walk = (dir: string): void => { for (const e of readdirSync(dir, { withFileTypes: true })) { if (SKIP.has(e.name) || n >= MANY) continue; const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) { n++; const s = statSync(f); out[path.relative(root, f)] = `${s.size}-${Math.round(s.mtimeMs)}` } } }
  walk(root); return out
}
const diff = (a: Files, b: Files): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k])
export function whyStarted(old: Run | null, now: Pick<Run, 'dir' | 'at' | 'orca' | 'files'>): string {
  if (!old) return '没有上次的记录，当作第一次启动'
  const changed = diff(old.files, now.files), sec = old.stopped ? Math.max(0, Math.round((now.at - old.stopped) / 1000)) : 0
  const files = changed.length ? `插件的文件改了 ${changed.length} 个：${changed.slice(0, 3).join('、')}${changed.length > 3 ? ' 等' : ''}` : ''
  const end = old.stopped ? `上次是正常停下的，隔了 ${sec} 秒` : '上次没有正常停下'
  const moved = old.dir && now.dir && old.dir !== now.dir ? `插件换了一个文件夹：从 ${old.dir} 换到 ${now.dir}` : ''
  if (old.crash) return `上次插件自己出错退出了：${old.crash}${(moved || files) && `；${moved || files}`}`
  if (old.orca !== now.orca) return `Orca 重新打开了（${end}）${(moved || files) && `；期间${moved || files}`}`
  if (moved) return `${moved}（${end}）`
  if (files) return `${files}，Orca 重新载入了它（${end}）`
  return old.stopped ? `Orca 没重开，文件也没变，是有人停用又启用，或点了重新载入（${end}）` : '上次没有正常停下，Orca 没重开，文件也没变：多半是插件的进程被强行结束了'
}
/** 开一笔新的。返回这次启动的原因，和停下、出错时要叫的两个函数。 */
export function beginRun(file: string, root: string, say: (s: string) => void): { why: string; stopped(): void; crashed(e: unknown): void } {
  let old: Run | null = null, files: Files = {}
  try { if (existsSync(file)) old = JSON.parse(readFileSync(file, 'utf8')) as Run } catch (e) { say(`上次启动的记录读不出来：${explain(e)}`) }
  try { files = snapshot(root) } catch (e) { say(`看不了插件自己的文件，这次分不出是不是文件改了：${explain(e)}`); files = old?.files ?? {} }
  const now: Run = { dir: path.resolve(root), at: Date.now(), orca: process.ppid, files, stopped: 0, crash: '' }
  const keep = (): void => { try { writePrivate(file, JSON.stringify(now)) } catch (e) { say(`这次启动没记下来，下次说不出为什么重启：${explain(e)}`) } }
  const why = whyStarted(old && typeof old === 'object' && old.files ? old : null, now); keep()
  return { why, stopped() { now.stopped = Date.now(); keep() }, crashed(e) { now.crash = explain(e).slice(0, 400); keep() } }
}
