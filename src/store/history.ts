// 记下收到和发出的消息（只在本机），别人引用时能找回原文。一行一条。
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import type { QuoteHint } from '../dingtalk/message'
import type { Got } from '../dingtalk/media'
import { explain, type Log } from '../log'
import { m, type Text } from '../text'
import { writePrivate } from './files'
type Row = { dir: 'in' | 'out'; conv: string; text: string; at: number; id?: string; who?: string; key?: string; start?: number; files?: Got[] }
/** who、how 会写进给 bot 的信，也会跟着没交出去的消息存下来：是「哪一句」，写信的时候才照语言写；旧版存下的是写好的字，照原样。 */
export type Quote = { found: boolean; text: string; who: Text; how: Text; files: Got[] }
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
      const here = rows.filter((r) => r.conv === conv), hit = (r: Row, how: Text): Quote => ({ found: true, text: r.text, files: r.files ?? [], who: r.dir === 'out' ? m('history.who.robot') : m('history.who.them', { name: r.who }), how }), miss = (how: Text): Quote => ({ found: false, text: '', who: '', files: [], how })
      const exact = here.filter((r) => (q.id && r.id === q.id) || (q.key && r.key === q.key)).at(-1); if (exact) return hit(exact, m('history.how.id'))
      if (q.given) return { found: true, text: q.given, files: [], who: q.mine ? m('history.who.robot') : m('history.who.one'), how: m('history.how.given') }
      if (q.mine && q.at) { const near = here.filter((r) => r.dir === 'out' && q.at >= (r.start ?? r.at) - NEAR && q.at <= r.at + NEAR); if (near.length === 1) return hit(near[0]!, m('history.how.time')); if (near.length) return miss(m('history.how.many', { n: near.length })) }
      return miss(q.mine ? m('history.how.noRobot') : q.id ? m('history.how.none') : m('history.how.noId'))
    }
  }
}
