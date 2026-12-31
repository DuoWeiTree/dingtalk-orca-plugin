// 和钉钉机器人的长连接：连上、每一帧立刻确认、断了就重连。只管收，不管回。
import { explain, type Log } from '../log'
import { forLog, m, type Text } from '../text'
import { openWs } from './ws'
/** on 通着；down 断了、正在重连；off 没在连（停了，或钉钉不让连）。why 是给人看的原因，照界面语言说；没有就是空的。 */
export type Live = { state: 'off' | 'connecting' | 'on' | 'down'; why: Text; since: number }
export type Raw = Record<string, unknown>
const TOPIC = '/v1.0/im/bot/messages/get', WAITS = [1, 2, 5, 10, 30], REFUSED_WAIT = 300, QUIET_MS = 180000
/** 主动探测：这么久没动静就问一声；这么久没回应再问一声；还没有就算断了。所以突然断网，大约 35 秒看得出来。 */
const PROBE = { idleMs: 15000, waitMs: 10000 }
class Refused extends Error {}
/** 只有把接口地址改成本机的测试环境，才许连本机。 */
export const isLocal = (url: string): boolean => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)
export const ofDing = (u: URL, apiBase: string, scheme: string): boolean => (u.protocol === scheme && /(^|\.)dingtalk\.com$/.test(u.hostname)) || (isLocal(apiBase) && isLocal(u.href))

async function ticket(apiBase: string, clientId: string, clientSecret: string, log: Log, signal: AbortSignal): Promise<{ url: string; host: string }> {
  const url = `${apiBase.replace(/\/+$/, '')}/v1.0/gateway/connections/open`, t0 = Date.now(); let r: Response, body: Raw
  try {
    r = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), body: JSON.stringify({ clientId, clientSecret, ua: 'dingtalk-orca-plugin', subscriptions: [{ type: 'CALLBACK', topic: TOPIC }] }) })
    body = await r.json().catch((e: Error) => ({ message: forLog(`返回不是 JSON（${e.name}）`) })) as Raw
  } catch (e) { throw new Error(forLog(`取连接地址失败：${url}，${Date.now() - t0}ms`), { cause: e }) }
  if (!r.ok || typeof body.endpoint !== 'string' || typeof body.ticket !== 'string') {
    const why = forLog(`取连接地址没成功：${url}，${Date.now() - t0}ms，HTTP ${r.status}，${String(body.code ?? '')} ${String(body.message ?? '')}`).trim()
    throw r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 ? new Refused(why) : new Error(why)
  }
  log.hideSecret(body.ticket)
  const u = URL.parse(body.endpoint); if (!u || !ofDing(u, apiBase, 'wss:')) throw new Error(forLog(`钉钉给的连接地址不对，没有连：${u?.host ?? '不是网址'}`))
  log.say(`取连接地址成功：${url}，${Date.now() - t0}ms，去连 ${u.host}`)
  return { url: `${body.endpoint}?ticket=${encodeURIComponent(body.ticket)}`, host: u.host }
}
export type StreamOptions = { apiBase: string; clientId: string; clientSecret: string; signal: AbortSignal; log: Log; onMessage(d: Raw): void; onStatus(s: Live): void; /** 断了以后等着重连时，给一个「马上就连」的办法；不等了就给 null。 */ onPause?(skip: (() => void) | null): void; waits?: number[]; /** 测试里改短。 */ probe?: { idleMs: number; waitMs: number } }
/** 一直连着，直到 signal 停下它。不抛错。 */
export async function runStream(o: StreamOptions): Promise<void> {
  const { log, signal } = o, waits = o.waits ?? WAITS, probe = o.probe ?? PROBE, tell = (state: Live['state'], why: Text = '', since = Date.now()) => { o.onStatus({ state, why, since }) }
  let tries = 0, downAt = 0, answers = false, toldNo = false; tell('connecting')
  const pause = (s: number) => new Promise<void>((r) => { const end = () => { clearTimeout(t); signal.removeEventListener('abort', end); o.onPause?.(null); r() }, t = setTimeout(end, s * 1000); signal.addEventListener('abort', end); o.onPause?.(end); if (signal.aborted) end() })
  /** 连一次，断开才返回。last 是最后一次有动静的时间。 */
  const once = async (): Promise<{ why: string; swap: boolean; lasted: number; last: number }> => {
    const t = await ticket(o.apiBase, o.clientId, o.clientSecret, log, signal), t0 = Date.now(); let why = '', swap = false, openAt = 0, last = Date.now(), pings = 0
    await new Promise<void>((done) => {
      /** 问了几声还没回应；askedAt 是最近一次问的时间。 */
      let asked = 0, askedAt = 0, notBefore = 0, tick = Date.now()
      const end = () => { clearTimeout(late); clearInterval(watch); signal.removeEventListener('abort', halt); ws.close(); done() }
      const halt = () => { why ||= forLog('停下了'); end() }, late = setTimeout(() => { why = forLog(`连 ${t.host} 15 秒没连上`); end() }, 15000)
      const ask = (now: number): void => { asked++; askedAt = now; ws.ping() }
      const watch = setInterval(() => {
        const now = Date.now(), gap = now - tick; tick = now; if (!openAt) return
        if (gap > 15000) { log.say(`停了 ${Math.round(gap / 1000)} 秒才接着走，电脑可能睡过，先问一声连接还在不在`); asked = 0; ask(now); return }
        if (pings && !asked && now - last > QUIET_MS) { why = forLog('三分钟没有任何动静，当作断线'); end(); return }
        if (!asked) { if (now - last >= probe.idleMs && now >= notBefore) ask(now); return }
        if (now - askedAt < probe.waitMs) return
        // 对方从没回应过探测，就不能拿「没回应」当断线，只好用上面三分钟那条
        if (!answers) { if (!toldNo) { toldNo = true; log.say(`${t.host} 没有回应主动探测，以前也没回应过，改用「三分钟没动静算断」`) } asked = 0; notBefore = now + 60000; return }
        if (asked === 1) { log.say(`问了一声，${probe.waitMs / 1000} 秒没回应，再问一次`); ask(now); return }
        why = forLog(`主动问了 ${asked} 次都没有回应，当作断线`); end()
      }, Math.min(1000, probe.waitMs / 2))
      const ws = openWs(t.url, {
        open: () => { clearTimeout(late); openAt = last = Date.now(); log.say(`连上 ${t.host}，${Date.now() - t0}ms${downAt ? `，之前断了 ${Math.round((Date.now() - downAt) / 1000)} 秒，第 ${tries} 次重连` : ''}`); downAt = 0; tell('on'); ask(openAt) }, // 一连上就问一声，早点知道对方回不回应
        alive: () => { last = Date.now(); asked = 0 },
        pong: () => { if (!answers) { answers = true; log.say(`${t.host} 会回应主动探测，${Date.now() - askedAt}ms`) } },
        close: (code, reason, error) => { why ||= forLog(`${t.host} 的连接${openAt ? '断开' : '没建成'}，代码 ${code} ${reason} ${error ? explain(error) : ''}`).trim(); end() },
        text: (data) => {
          let f: { type?: string; headers?: { topic?: string; messageId?: string }; data?: string }
          try { f = JSON.parse(data) } catch (x) { log.say(`收到看不懂的数据，长 ${data.length}：${(x as Error).name}`); return }
          const topic = f.headers?.topic
          if (f.type === 'SYSTEM' && topic === 'disconnect') { why = forLog('钉钉要求换一条连接'); swap = true; end(); return }
          if (f.type === 'SYSTEM' && topic === 'ping') pings++
          else if (f.type === 'CALLBACK' && topic === TOPIC) { try { o.onMessage(JSON.parse(f.data ?? '') as Raw) } catch (x) { log.say(`收下消息时出错：${explain(x)}`) } } // 先存好再确认
          else log.say(`别的数据：${f.type} ${topic}`)
          ws.send(JSON.stringify({ code: 200, message: 'OK', headers: { contentType: 'application/json', messageId: f.headers?.messageId }, data: f.type === 'SYSTEM' ? f.data ?? '' : '{"response":""}' }))
        }
      })
      signal.addEventListener('abort', halt); if (signal.aborted) halt()
    })
    return { why, swap, lasted: openAt ? Date.now() - openAt : 0, last: openAt ? last : 0 }
  }
  while (!signal.aborted) {
    let why = '', swap = false, refused = false, last = 0
    try { const r = await once(); ({ why, swap, last } = r); if (r.lasted > 10000) tries = 0 } catch (e) { why = explain(e); refused = e instanceof Refused }
    if (signal.aborted) break
    if (swap) { log.say(`${why}，马上换`); continue }
    const wait = refused ? REFUSED_WAIT : waits[Math.min(tries++, waits.length - 1)]!; downAt ||= last || Date.now()
    log.say(`和钉钉的连接断了：${why}；${wait} 秒后重连`); tell(refused ? 'off' : 'down', refused ? m('dt.live.refused') : /timeout|秒没|没有回应|没有任何动静/i.test(why) ? m('dt.live.silent') : m('dt.live.unreachable'), downAt); await pause(wait)
  }
  tell('off')
}
