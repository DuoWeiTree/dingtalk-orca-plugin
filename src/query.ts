// 本机查询口：bot 来查存在这台电脑上的个人事件。只在这台电脑上能连，只读，要带口令。
// 地址和口令每次启动都换。bot 不用知道它们：写在一个只有本人能读的文件里，curl 用 -K 读那个文件就行。
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
import { BadAsk, LIMIT, LIMIT_MAX, topicName, TOPICS, when, type Ask, type Topic } from './store/find'
import type { Inbox, Rec } from './store/inbox'
import { inZh, list, m, say, semi, sent, t, type Msg, type Text } from './text'
export type Local = { /** 哪家公司；name 是不带人名的公司名；out 是这一家的登录过期了。 */ company?: string; name?: string; out?: boolean; who: string; box: Inbox | null; /** 这一类开着没有。 */ on: boolean; /** 有没有哪一类开着。 */ any: boolean; since: number; /** 还要提醒 bot 的几句。是「哪一句加参数」的，回答的时候照当时的语言写。 */ tips: Text[] }
// 条件的名字（kind、person…）和回答里的字段名（ok、why、tip、items…）是小技能里写明的，不跟语言走；跟着语言走的只有写给 bot 看的那几句话，回答的那一刻才取。
const PARAMS = ['kind', 'company', 'person', 'group', 'word', 'from', 'to', 'since', 'page', 'limit'], kinds = (): Msg => list((Object.keys(TOPICS) as Topic[]).map((k) => m('query.kind', { kind: k, name: topicName(k) })))
const useDws = (): string => t('query.dws'), names = (ls: Local[]): Msg => list(ls.map((l) => m('query.company', { name: l.company })))
/** Windows 上的 curl 可能按系统自己的编码送中文过来，不是 UTF-8 的就按 GB18030 认。 */
function decode(s: string): string {
  const b = Buffer.from(s.replace(/\+/g, ' ').replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('gb18030').decode(b) }
}
/** 北京时间：「2026-01-31」或「2026-01-31 09:00」。只写日期的，结束算到那天最后。 */
function time(name: string, s: string, end: boolean): number {
  if (!s) return 0; const d = s.match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d)(:\d\d)?)?$/), at = d ? Date.parse(`${d[1]}T${d[2] ?? (end ? '23:59' : '00:00')}${d[3] ?? (end ? ':59' : ':00')}+08:00`) : NaN
  if (!Number.isFinite(at)) throw new BadAsk(t('query.bad.time', { name })); return at + (end ? 999 : 0)
}
export function read(query: string): Ask {
  const x: Record<string, string> = {}
  for (const p of query.split('&').filter(Boolean)) { const i = p.indexOf('='), k = decode(i < 0 ? p : p.slice(0, i)); if (!PARAMS.includes(k)) throw new BadAsk(t('query.bad.param', { name: k.slice(0, 20), all: list(PARAMS) })); x[k] = decode(i < 0 ? '' : p.slice(i + 1)).trim() }
  const kind = x.kind ?? '', limit = x.limit ? Number(x.limit) : LIMIT; if (!Object.hasOwn(TOPICS, kind)) throw new BadAsk(t('query.bad.kind', { kinds: kinds() }))
  if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) throw new BadAsk(t('query.bad.limit', { max: LIMIT_MAX })); if (kind !== 'chats' && (x.person || x.group)) throw new BadAsk(t('query.bad.person'))
  return { topic: kind as Topic, ...(x.company && { company: x.company }), person: x.person ?? '', group: x.group ?? '', words: (x.word ?? '').split(/\s+/).filter(Boolean).slice(0, 5), from: time('from', x.from ?? '', false), to: time('to', x.to ?? '', true), since: x.since ?? '', page: x.page ?? '', limit }
}
/** why 是没查的原因：交回去的是「哪一句加参数」，日志里写成中文；回答里的那一份已经照当时的语言写好。 */
export function answer(q: Ask, l: Local): { body: object; n: number; more: boolean; why: Text } {
  const no = (why: Msg, tip: string) => ({ body: { ok: false, why: say(why), tip }, n: 0, more: false, why })
  if (!l.who) return no(m('query.no.login'), t('query.no.login.tip', { use: useDws() }))
  if (!l.any) return no(m('query.no.any'), useDws()); if (!l.on || !l.box) return no(m('query.no.kind', { name: topicName(q.topic) }), useDws())
  const r = l.box.find(q), early = !l.since || ((!q.from || q.from < l.since) && !q.since) // 问的那段有一部分在开始收以前
  const tips = [...r.tips, ...l.tips.map((x) => say(x)), ...(early ? [l.since ? t('query.tip.since', { since: when(l.since) }) : t('query.tip.never')] : []), ...(q.topic === 'chats' ? [] : [t('query.partial')])]
  return { body: { ok: true, kind: q.topic, me: l.who, count: r.items.length, items: r.items, more: r.more, ...(r.page && { page: r.page }), mark: r.mark, ...(tips.length && { tips }) }, n: r.items.length, more: r.more, why: '' }
}
const tag = (l: Local): string => path.basename(l.box?.dir ?? '').slice(0, 8), byTime = (x: Rec): string => String(x.time ?? x.changed ?? '')
/** 登录着几家公司：每家各查各的，合起来按时间排，每条写明是哪一家。page、mark 里带着每一家各自的。 */
export function answerAll(q: Ask, ls: Local[]): ReturnType<typeof answer> {
  const pick = q.company ? ls.filter((l) => l.company === q.company || l.name === q.company) : ls, some = q.company && !pick.length ? ls.filter((l) => l.company?.includes(q.company!)) : pick
  if (q.company && !some.length) throw new BadAsk(ls.length ? t('query.bad.company', { names: names(ls) }) : t('query.no.login'))
  const parts = (s: string): Map<string, string> => new Map(s.split('.').filter((y) => y.includes(':')).map((y) => [y.slice(0, y.indexOf(':')), y.slice(y.indexOf(':') + 1)])), old = parts(q.since), pages = parts(q.page)
  if (ls.length < 2) { const l = ls[0] && !ls[0].out ? ls[0] : { who: '', box: null, on: false, any: false, since: 0, tips: [] }, id = tag(l); if ((old.size && !old.has(id)) || (pages.size && !pages.has(id))) throw new BadAsk(t('query.bad.otherCompany')); return answer({ ...q, since: old.get(id) ?? q.since, page: pages.get(id) ?? q.page }, l) }
  if ((q.since && !old.size) || (q.page && !pages.size)) throw new BadAsk(t('query.bad.single'))
  const go = some.filter((l) => !q.page || pages.has(tag(l))), each = Math.max(1, Math.ceil(q.limit / Math.max(1, go.length)))
  const got = go.map((l) => ({ l, a: l.out ? { body: { ok: false }, n: 0, more: false, why: m('query.no.expired') as Text } : answer({ ...q, limit: each, since: old.get(tag(l)) ?? '', page: pages.get(tag(l)) ?? '' }, l) })), good = got.filter((x) => !x.a.why)
  const off = got.filter((x) => x.a.why).map((x) => m('query.off', { company: x.l.company, why: x.a.why })); if (!good.length) { const why = off.length ? semi(off) : m('query.no.none'); return { body: { ok: false, why: say(why), tip: useDws() }, n: 0, more: false, why } }
  type Body = { items: Rec[]; page?: string; mark: string; tips?: string[] }; const seen = new Set<unknown>(), all = good.flatMap(({ l, a }) => (a.body as Body).items.map((x): Rec => ({ company: l.company, ...x }))).filter((x) => (q.topic !== 'chats' || !seen.has(x.id)) && !!seen.add(x.id)).sort((p, s) => byTime(p).localeCompare(byTime(s)))
  const join = (f: (b: Body) => string | undefined): string => good.flatMap(({ l, a }) => { const v = f(a.body as Body); return v ? [`${tag(l)}:${v}`] : [] }).join('.'), tips = new Map<string, Local[]>(); for (const { l, a } of good) for (const tip of (a.body as Body).tips ?? []) tips.set(tip, [...(tips.get(tip) ?? []), l])
  const more = good.some((x) => x.a.more), page = join((b) => b.page), said = [...tips].map(([tip, who]) => (who.length === good.length ? tip : t('query.tip.for', { who: sent(...who.map((l) => m('query.company', { name: l.company }))), tip })))
  return { body: { ok: true, kind: q.topic, me: good[0]!.l.who, companies: some.map((l) => l.company), count: all.length, items: all, more, ...(page && { page }), mark: join((b) => b.mark), tips: [...off.map((x) => say(x)), ...said, t('query.tip.companies', { n: ls.length, names: names(ls) })] }, n: all.length, more, why: '' }
}
export function createQuery(o: { log: Log; local(t: Topic): Local[] }) {
  const { log } = o; let srv: http.Server | null = null, file = '', mine = '', starting: Promise<void> | null = null, dead = false
  function handle(q: http.IncomingMessage, r: http.ServerResponse, here: string, key: string): void {
    const t0 = performance.now(), send = (code: number, x: object): void => { r.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(x) + '\n') }
    const refuse = (code: number, why: Msg): void => { q.resume(); log.say(`查询口拒绝了一次：${inZh(why)}`); send(code, { ok: false, why: say(why) }) }, got = Buffer.from(String(q.headers['x-key'] ?? '')), want = Buffer.from(key), [at, query = ''] = (q.url ?? '/').split('?', 2)
    if (q.headers.host !== here || q.headers.origin || q.headers['sec-fetch-site']) return refuse(403, m('query.refuse.web')) // 网页发来的都带着这些
    if (got.length !== want.length || !timingSafeEqual(got, want)) return refuse(401, m('query.refuse.key')); if (q.method !== 'GET') return refuse(405, m('query.refuse.method')); if (at !== '/') return refuse(404, m('query.refuse.path'))
    let topic = ''; try {
      const a = read(query!); topic = inZh(topicName(a.topic)); const x = answerAll(a, o.local(a.topic)); send(200, x.body)
      log.say(`查询口：查${topic}，${x.why ? `没查，${inZh(x.why)}` : `给了 ${x.n} 条${x.more ? '，还有' : ''}${a.since ? '，只要新的' : ''}`}，${(performance.now() - t0).toFixed(1)}ms`) // 不抄查的词，不抄内容
    } catch (e) { if (e instanceof BadAsk) { log.say(`查询口：查${topic || '什么没写对'}，问法不对`); return send(400, { ok: false, why: e.message }) } log.say(`查询口：查${topic}出错，${(performance.now() - t0).toFixed(1)}ms，${explain(e)}`); send(500, { ok: false, why: t('query.error'), tip: useDws() }) }
  }
  return {
    /** 开起来，把地址和口令写进 f。开着就不动。 */
    start: (f: string): Promise<void> => dead ? Promise.resolve() : starting ??= new Promise<void>((done, bad) => {
      const key = randomBytes(24).toString('base64url'), s = http.createServer((q, r) => handle(q, r, `127.0.0.1:${(s.address() as AddressInfo | null)?.port}`, key)); log.hideSecret(key); s.once('error', bad)
      s.listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; srv = s; try { writePrivate(f, `# ${t('query.conf.note')}\nurl = "http://127.0.0.1:${port}/"\nheader = "x-key: ${key}"\nget\nsilent\nshow-error\nnoproxy = "*"\nmax-time = 20\n`); file = f; mine = key; log.say(`查询口开好了：127.0.0.1，端口 ${port}，地址和口令在 ${f}`); done() } catch (e) { s.close(); bad(e as Error) } })
    }).catch((e: unknown) => { starting = null; log.say(`查询口开不了：${explain(e)}`) }),
    /** 停下，删掉那个文件。已经是新开的那一份写的，就不删。last：插件要停了，不再开。 */
    async stop(last = true): Promise<void> { dead ||= last; await starting; const s = srv; srv = null; starting = null; if (!s) return; try { if (existsSync(file) && readFileSync(file, 'utf8').includes(mine)) rmSync(file) } catch (e) { log.say(`查询口的文件没删掉：${file}，${explain(e)}`) } log.say('查询口关了，地址文件删了'); s.closeAllConnections(); await new Promise<void>((r) => { s.close(() => r()) }) }
  }
}
