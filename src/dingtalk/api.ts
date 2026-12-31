// 用机器人自己的令牌调钉钉接口：连不上就再试，每次都留痕，并把失败分清楚（没有权限、太频繁、文件不行、说不准）。
import { explain, type Log } from '../log'
import { forLog, m, type Text } from '../text'
const AGAIN = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'])
/** 只有这几种能确定对方没收到。 */
export const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
/** norights 没有权限；busy 太频繁；unsure 可能其实成了；other 别的。 */
export type Sort = 'norights' | 'busy' | 'unsure' | 'other'
/** 日志里写的说法；给人看的在文字表里（link.sort.*）。 */
export const SORTS: Record<Sort, string> = { norights: forLog('没有权限'), busy: forLog('太频繁'), unsure: forLog('不确定成没成'), other: forLog('不是权限问题') }
/** message 只进日志。short 是能给人看的一句话：钉钉的原话照原样，自己写的说明是「哪一句」，用的时候才照语言写。code、said 是钉钉给的错误码和原话。 */
export class ApiError extends Error { constructor(message: string, readonly short: Text, readonly more: { status?: number; code?: string; said?: string; sort?: Sort } = {}, cause?: unknown) { super(message, { cause }) } }
/** 没有权限有好几种说法：新接口多半是 HTTP 403，老接口是 60011。先排掉限流和 IP 不对，它们也可能带着「权限」两个字。 */
export function sortOf(status: number, code: string, said: string): Sort {
  if (status === 429 || /qps|limit|throttl|too\.?(fast|many)|tooFast/i.test(code) || /限流|太频繁/.test(said)) return 'busy'
  if (/^ip\./i.test(code)) return 'other'
  if (status === 403 || code === '60011' || /permission|accessdenied|unauthori[sz]ed|auth\.(error|failed)|robotCode\.auth|notAllow\\?\.sendOTO/i.test(code) || /权限|permission denied/i.test(said)) return 'norights'
  return status >= 500 ? 'unsure' : 'other'
}
/** 钉钉会说缺哪一项，例如「所需的权限：[qyapi_robot_sendmsg]」。 */
export const missing = (said: string): string => said.match(/\[([\w.:-]{3,60})\]/)?.[1] ?? said.match(/\b(?:qyapi_\w+|[A-Z]\w+(?:\.\w+){1,3})\b/)?.[0] ?? ''
type Rec = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
export type Api = ReturnType<typeof createApi>
export function createApi(o: { apiBase: string; clientId: string; clientSecret: string; log: Log }) {
  const { log } = o, base = o.apiBase.replace(/\/+$/, ''); let token: { value: string; until: number } | null = null
  /** 发一次请求，最多试三次。once：做两遍会出两份的事，只有确定没送到才再试。 */
  async function ask(what: string, url: string, init: RequestInit, timeout: number, once = false): Promise<Response> {
    const u = new URL(url), where = u.host + u.pathname // 问号后面可能有令牌，不写进日志
    for (let n = 1; ; n++) {
      const t0 = Date.now(); let err: ApiError, again: boolean
      try {
        const r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) }); if (r.ok) { log.say(`${what}成功：${where}，${Date.now() - t0}ms，第 ${n} 次`); return r }
        const b = await r.text(); let j: Rec = {}; try { j = JSON.parse(b) as Rec } catch { /* 不是 JSON，下面记长度 */ }
        const code = str(j.code), said = str(j.message), sort = sortOf(r.status, code, said)
        err = new ApiError(forLog(`${what}没成功：${where}，${Date.now() - t0}ms，HTTP ${r.status}，${code || `正文 ${b.length} 字`} ${said}`), said || `HTTP ${r.status}`, { status: r.status, code: code || `HTTP ${r.status}`, said, sort }); again = r.status === 429 || (r.status >= 500 && !once)
      } catch (e) {
        const code = (e as { cause?: { code?: string } }).cause?.code ?? ''; err = new ApiError(forLog(`${what}失败：${where}，${Date.now() - t0}ms`), (e as Error).name === 'TimeoutError' ? m('dt.slow', { n: timeout / 1000 }) : m('dt.unreachable', { code: code || (e as Error).name }), { code: code || (e as Error).name, sort: once && !NOT_SENT.has(code) ? 'unsure' : 'other' }, e); again = (once ? NOT_SENT : AGAIN).has(code)
      }
      log.say(`第 ${n} 次，${explain(err)}`); if (!again || n >= 3) throw err
      await new Promise((r) => setTimeout(r, n * 500))
    }
  }
  const post = async (what: string, p: string, body: object, headers: Record<string, string> = {}, once = false): Promise<Rec> => (await ask(what, base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }, 15000, once)).json() as Promise<Rec>
  async function getToken(): Promise<string> {
    if (token && Date.now() < token.until) return token.value
    const j = await post(forLog('取机器人令牌'), '/v1.0/oauth2/accessToken', { appKey: o.clientId, appSecret: o.clientSecret }), v = j.accessToken
    if (typeof v !== 'string') throw new ApiError(forLog(`取机器人令牌：返回里没有 accessToken，字段 ${Object.keys(j).join('、')}`), m('dt.noToken'))
    log.hideSecret(v); token = { value: v, until: Date.now() + (Number(j.expireIn ?? 7200) - 300) * 1000 }; return v
  }
  /** 带着令牌做一件事；钉钉说令牌失效，就换一个再做一次。 */
  async function withToken<T>(job: (token: string) => Promise<T>): Promise<T> {
    try { return await job(await getToken()) } catch (e) {
      if (!(e instanceof ApiError) || !(e.more.status === 401 || /^(40001|40014|42001)$|token\.invalid|token\.notExisted/.test(e.more.code ?? ''))) throw e
      log.say('令牌失效，换一个再试'); token = null; return job(await getToken())
    }
  }
  return { ask, withToken, /** 新接口：令牌放在请求头里。 */ call: (what: string, p: string, body: object, once = false): Promise<Rec> => withToken((t) => post(what, p, body, { 'x-acs-dingtalk-access-token': t }, once)) }
}
