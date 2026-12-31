// 插件是哪一版：只从装着的这一份的清单里读，界面和日志都用它，别处不另写。
import { readFileSync } from 'node:fs'
import { explain, type Log } from './log'
/** 读不到就是空的，界面上写「v?」；为什么读不到写进日志。 */
export function readVersion(file: string, log: Pick<Log, 'say'>): string {
  let v: unknown; try { v = (JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown } | null)?.version } catch (e) { log.say(`版本号没读到，界面上写「v?」。读的是 ${file}：${explain(e)}`); return '' }
  if (typeof v === 'string' && v.trim()) return v.trim(); log.say(`版本号没读到，界面上写「v?」。读的是 ${file}：里面${v === undefined ? '没有 version' : ' version 不是一段字'}`); return ''
}
