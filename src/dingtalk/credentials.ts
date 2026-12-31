// 拿凭据去钉钉换一次令牌，看对不对。只为核对：令牌用完就扔，不连机器人、不收发消息。
import { explain, type Log } from '../log'
import { m, type Text } from '../text'
/** why 会到界面上：钉钉的原话照原样，自己写的说明是「哪一句」。 */
export type Verdict = { kind: 'ok' } | { kind: 'rejected' | 'unreachable'; why: Text }
export async function checkCredentials(apiBase: string, clientId: string, secret: string, log: Log, timeoutMs = 10000): Promise<Verdict> {
  const url = `${apiBase.replace(/\/+$/, '')}/v1.0/oauth2/accessToken`, t0 = Date.now(), took = () => `${Date.now() - t0}ms`
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appKey: clientId, appSecret: secret }), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
    const body = await r.text(); let j: { accessToken?: string; code?: string; message?: string } = {}
    try { j = JSON.parse(body) ?? {} } catch (e) { log.say(`核对凭据：返回的不是 JSON，长 ${body.length}，${(e as Error).name}`) }
    if (r.ok && j.accessToken) { log.hideSecret(j.accessToken); log.say(`核对凭据通过：${url}，HTTP ${r.status}，${took()}`); return { kind: 'ok' } }
    const why = `HTTP ${r.status} ${j.code ?? ''} ${j.message ?? ''}`.trim()
    log.say(`核对凭据没通过：${url}，${took()}，${why}`)
    return { kind: r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status) ? 'rejected' : 'unreachable', why: log.mask(why) }
  } catch (e) {
    log.say(`核对凭据时连不上钉钉：${url}，${took()}，${explain(e)}`)
    const x = e as Error & { cause?: { code?: string } }
    return { kind: 'unreachable', why: x.name === 'TimeoutError' ? m('dt.noAnswer', { n: timeoutMs / 1000 }) : m('dt.unreachable', { code: x.cause?.code ?? x.name }) }
  }
}
