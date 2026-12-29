// 本机查询口：bot 来查存在这台电脑上的个人事件。只在这台电脑上能连，只读，要带口令。
// 地址和口令每次启动都换。bot 不用知道它们：写在一个只有本人能读的文件里，curl 用 -K 读那个文件就行。
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
import { BadAsk, LIMIT, LIMIT_MAX, TOPICS, when, type Ask, type Topic } from './store/find'
import type { Inbox } from './store/inbox'
export type Local = { who: string; box: Inbox | null; /** 这一类开着没有。 */ on: boolean; /** 有没有哪一类开着。 */ any: boolean; since: number; tips: string[] }
const PARAMS = ['kind', 'person', 'group', 'word', 'from', 'to', 'since', 'page', 'limit'], KINDS = Object.entries(TOPICS).map(([k, x]) => `${k}（${x.name}）`).join('、')
const DWS = '请改用 dws 查（看钉钉的那些技能）', PARTIAL = '这里只有开着以后送来的新建和变动，要看全部的请用 dws 查'
/** Windows 上的 curl 可能按系统自己的编码送中文过来，不是 UTF-8 的就按 GB18030 认。 */
function decode(s: string): string {
  const b = Buffer.from(s.replace(/\+/g, ' ').replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('gb18030').decode(b) }
}
/** 北京时间：「2026-01-31」或「2026-01-31 09:00」。只写日期的，结束算到那天最后。 */
function time(name: string, s: string, end: boolean): number {
  if (!s) return 0; const m = s.match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d)(:\d\d)?)?$/), t = m ? Date.parse(`${m[1]}T${m[2] ?? (end ? '23:59' : '00:00')}${m[3] ?? (end ? ':59' : ':00')}+08:00`) : NaN
  if (!Number.isFinite(t)) throw new BadAsk(`${name} 要写成北京时间，例如 2026-01-31 或 2026-01-31 09:00`); return t + (end ? 999 : 0)
}
export function read(query: string): Ask {
  const x: Record<string, string> = {}
  for (const p of query.split('&').filter(Boolean)) { const i = p.indexOf('='), k = decode(i < 0 ? p : p.slice(0, i)); if (!PARAMS.includes(k)) throw new BadAsk(`没有「${k.slice(0, 20)}」这个条件，能用的是 ${PARAMS.join('、')}`); x[k] = decode(i < 0 ? '' : p.slice(i + 1)).trim() }
  const kind = x.kind ?? '', limit = x.limit ? Number(x.limit) : LIMIT; if (!Object.hasOwn(TOPICS, kind)) throw new BadAsk(`kind 要写查哪一类：${KINDS}`)
  if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) throw new BadAsk(`limit 是 1 到 ${LIMIT_MAX} 的整数`); if (kind !== 'chats' && (x.person || x.group)) throw new BadAsk('只有聊天能按 person、group 查，别的请用 word')
  return { topic: kind as Topic, person: x.person ?? '', group: x.group ?? '', words: (x.word ?? '').split(/\s+/).filter(Boolean).slice(0, 5), from: time('from', x.from ?? '', false), to: time('to', x.to ?? '', true), since: x.since ?? '', page: x.page ?? '', limit }
}
export function answer(q: Ask, l: Local): { body: object; n: number; more: boolean; why: string } {
  const no = (why: string, tip: string) => ({ body: { ok: false, why, tip }, n: 0, more: false, why }), { name } = TOPICS[q.topic]
  if (!l.who) return no('这台电脑还没登录钉钉', `本机查不到。${DWS}；dws 也说没登录的话，请主人在 Orca 右侧「钉钉」面板扫码登录`)
  if (!l.any) return no('主人没有在监听，本机不收', DWS); if (!l.on || !l.box) return no(`主人没有打开收「${name}」的开关，本机没有`, DWS)
  const r = l.box.find(q), early = !l.since || ((!q.from || q.from < l.since) && !q.since) // 问的那段有一部分在开始收以前
  const tips = [...r.tips, ...l.tips, ...(early ? [l.since ? `本机从 ${when(l.since)} 开始收，更早的不全，需要的话用 dws 查` : '还没连上过钉钉，本机可能是空的，请用 dws 查'] : []), ...(q.topic === 'chats' ? [] : [PARTIAL])]
  return { body: { ok: true, kind: q.topic, me: l.who, count: r.items.length, items: r.items, more: r.more, ...(r.page && { page: r.page }), mark: r.mark, ...(tips.length && { tips }) }, n: r.items.length, more: r.more, why: '' }
}
export function createQuery(o: { log: Log; local(t: Topic): Local }) {
  const { log } = o; let srv: http.Server | null = null, file = '', mine = '', starting: Promise<void> | null = null, dead = false
  function handle(q: http.IncomingMessage, r: http.ServerResponse, here: string, key: string): void {
    const t0 = performance.now(), send = (code: number, x: object): void => { r.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(x) + '\n') }
    const refuse = (code: number, why: string): void => { q.resume(); log.say(`查询口拒绝了一次：${why}`); send(code, { ok: false, why }) }, got = Buffer.from(String(q.headers['x-key'] ?? '')), want = Buffer.from(key), [at, query = ''] = (q.url ?? '/').split('?', 2)
    if (q.headers.host !== here || q.headers.origin || q.headers['sec-fetch-site']) return refuse(403, '网页不能来查') // 网页发来的都带着这些
    if (got.length !== want.length || !timingSafeEqual(got, want)) return refuse(401, '口令不对，请重新读一次技能里写的那个文件'); if (q.method !== 'GET') return refuse(405, '只能查，不能改'); if (at !== '/') return refuse(404, '没有这个地址')
    let topic = ''; try {
      const a = read(query!); topic = TOPICS[a.topic].name; const x = answer(a, o.local(a.topic)); send(200, x.body)
      log.say(`查询口：查${topic}，${x.why ? `没查，${x.why}` : `给了 ${x.n} 条${x.more ? '，还有' : ''}${a.since ? '，只要新的' : ''}`}，${(performance.now() - t0).toFixed(1)}ms`) // 不抄查的词，不抄内容
    } catch (e) { if (e instanceof BadAsk) { log.say(`查询口：查${topic || '什么没写对'}，问法不对`); return send(400, { ok: false, why: e.message }) } log.say(`查询口：查${topic}出错，${(performance.now() - t0).toFixed(1)}ms，${explain(e)}`); send(500, { ok: false, why: '本机查的时候出错了', tip: DWS }) }
  }
  return {
    /** 开起来，把地址和口令写进 f。开着就不动。 */
    start: (f: string): Promise<void> => dead ? Promise.resolve() : starting ??= new Promise<void>((done, bad) => {
      const key = randomBytes(24).toString('base64url'), s = http.createServer((q, r) => handle(q, r, `127.0.0.1:${(s.address() as AddressInfo | null)?.port}`, key)); log.hideSecret(key); s.once('error', bad)
      s.listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; srv = s; try { writePrivate(f, `# 这个文件由插件每次启动时换新，不要改，也不要把里面的口令告诉别人\nurl = "http://127.0.0.1:${port}/"\nheader = "x-key: ${key}"\nget\nsilent\nshow-error\nnoproxy = "*"\nmax-time = 20\n`); file = f; mine = key; log.say(`查询口开好了：127.0.0.1，端口 ${port}，地址和口令在 ${f}`); done() } catch (e) { s.close(); bad(e as Error) } })
    }).catch((e: unknown) => { starting = null; log.say(`查询口开不了：${explain(e)}`) }),
    /** 停下，删掉那个文件。已经是新开的那一份写的，就不删。last：插件要停了，不再开。 */
    async stop(last = true): Promise<void> { dead ||= last; await starting; const s = srv; srv = null; starting = null; if (!s) return; try { if (existsSync(file) && readFileSync(file, 'utf8').includes(mine)) rmSync(file) } catch (e) { log.say(`查询口的文件没删掉：${file}，${explain(e)}`) } s.closeAllConnections(); await new Promise<void>((r) => { s.close(() => r()) }) }
  }
}
