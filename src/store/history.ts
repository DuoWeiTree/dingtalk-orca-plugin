// 记下收到和发出的消息（只在本机），别人引用时能找回原文。一行一条。
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import type { QuoteHint } from '../dingtalk/message'
import type { Got } from '../dingtalk/media'
import { explain, type Log } from '../log'
import { writePrivate } from './files'
type Row = { dir: 'in' | 'out'; conv: string; text: string; at: number; id?: string; who?: string; key?: string; start?: number; files?: Got[] }
export type Quote = { found: boolean; text: string; who: string; how: string; files: Got[] }
const ROWS = 5000, CHARS = 4000, NEAR = 2000
export type History = ReturnType<typeof createHistory>
export function createHistory(file: string, days: () => number, log: Log) {
  let rows: Row[] = [], bad = 0
  if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) if (l) try { rows.push(JSON.parse(l) as Row) } catch { bad++ }
  if (bad) log.say(`消息记录里有 ${bad} 行坏了，跳过`)
  const trim = (): void => { rows = rows.filter((r) => Date.now() - r.at < days() * 86400000).slice(-ROWS); writePrivate(file, rows.map((r) => JSON.stringify(r) + '\n').join('')) }
  trim()
  return {
    trim,
    add(r: Row): void { const x = { ...r, text: r.text.slice(0, CHARS) }; rows.push(x); if (rows.length > ROWS * 1.2) { trim(); return } try { appendFileSync(file, JSON.stringify(x) + '\n', { mode: 0o600 }) } catch (e) { log.say(`消息记录存不下来，引用时可能找不到原文：${explain(e)}`) } },
    addFiles(id: string, files: Got[]): void { const x = rows.filter((r) => r.id === id).at(-1); if (x) { x.files = files; trim() } },
    /** 找被引用的原文。对不上就明说，不猜。 */
    find(q: QuoteHint, conv: string): Quote {
      const here = rows.filter((r) => r.conv === conv), hit = (r: Row, how: string): Quote => ({ found: true, text: r.text, files: r.files ?? [], who: r.dir === 'out' ? '机器人之前的回答' : `${r.who} 之前说的`, how }), miss = (how: string): Quote => ({ found: false, text: '', who: '', files: [], how })
      const exact = here.filter((r) => (q.id && r.id === q.id) || (q.key && r.key === q.key)).at(-1); if (exact) return hit(exact, '按消息编号')
      if (q.given) return { found: true, text: q.given, files: [], who: q.mine ? '机器人之前的回答' : '一条消息', how: '钉钉直接给了原文' }
      if (q.mine && q.at) { const near = here.filter((r) => r.dir === 'out' && q.at >= (r.start ?? r.at) - NEAR && q.at <= r.at + NEAR); if (near.length === 1) return hit(near[0]!, '按发送时间'); if (near.length) return miss(`那个时间前后机器人发过 ${near.length} 条，分不清是哪条`) }
      return miss(q.mine ? '引用的是机器人的话，但本机没有对应记录' : q.id ? '引用的消息本机没有记录' : '钉钉没给编号')
    }
  }
}
