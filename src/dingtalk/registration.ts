// 扫码建机器人：init 拿一次性编号 → begin 拿二维码地址 → 一遍遍 poll 问结果。
// 依据钉钉官方示例仓库 open-dingtalk/dingtalk-tutorial-python 的 app_registration/CONTRACT.md。
// 契约里可选的 source（来源标识）我们没有自己的，所以不传，也不冒用别家的。
import { explain, type Log } from '../log'
import { m, Told, told, whyOf, type Msg, type Text } from '../text'
const MIDDLE = ['WAITING', 'SCANNED', 'CREATING', 'SELECTING', 'PUBLISHING', 'APPROVING'] as const
export type Middle = (typeof MIDDLE)[number]
export type Status = Middle | 'SUCCESS' | 'FAIL' | 'EXPIRED' | 'CANCELLED' | 'ERROR'
export const isMiddle = (s: string): s is Middle => (MIDDLE as readonly string[]).includes(s)
/** deviceCode 能换出机器人的密钥，按密钥对待：不写日志、不给面板、用完就扔。 */
export type Ticket = { deviceCode: string; url: string; expiresAt: number; intervalMs: number }
export type Robot = { clientId: string; clientSecret: string; userId: string; /** 扫码的人在哪家公司，没给就是空的。 */ corpId: string; name: string }
export type End = { status: 'SUCCESS'; robot: Robot } | { status: 'FAIL' | 'EXPIRED' | 'CANCELLED' } | { status: 'ERROR'; /** 给人看的原因，照界面语言说。 */ why: Text }
export const NAME_MAX = 64
type Rec = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
/** soft：没问成（连不上、超时、对方忙），不代表结果不好。原因是「哪一句」：日志里是中文，给人看时照界面语言说。 */
class CallError extends Told { constructor(readonly soft: boolean, why: Msg, cause?: unknown) { super(why, { cause }); this.name = 'CallError' } }

async function call(base: string, step: 'init' | 'begin' | 'poll', body: object, log: Log, timeoutMs: number, signal?: AbortSignal, mute = false): Promise<Rec> {
  const url = `${base.replace(/\/+$/, '')}/app/registration/${step}`, t0 = Date.now(), took = () => `${Date.now() - t0}ms`, timeout = AbortSignal.timeout(timeoutMs)
  let r: Response, text: string
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout })
    text = await r.text()
  } catch (e) {
    if (!signal?.aborted && !mute) log.say(`扫码 ${step} 没连上：${url}，${took()}，${explain(e)}`)
    const x = e as Error & { cause?: { code?: string } }
    throw new CallError(true, timeout.aborted ? m('dt.noAnswer', { n: timeoutMs / 1000 }) : m('dt.unreachable', { code: x.cause?.code ?? x.name }), e)
  }
  let j: Rec | null = null
  try { const v: unknown = JSON.parse(text); if (v && typeof v === 'object' && !Array.isArray(v)) j = v as Rec } catch (e) { log.say(`扫码 ${step}：返回的不是 JSON，长 ${text.length}，${(e as Error).name}`) }
  const code = j?.errcode ?? 0
  if (r.ok && j && code === 0) { if (step !== 'poll') log.say(`扫码 ${step} 成功：${url}，HTTP ${r.status}，${took()}`); return j }
  const why = `HTTP ${r.status}${code === 0 ? '' : ` ${String(code)}`}` // errmsg 的原文不抄：契约要求不要附进错误信息
  if (!mute) log.say(`扫码 ${step} 没成功：${url}，${took()}，${why}`)
  throw new CallError(r.status >= 500 || r.status === 429 || r.status === 408, m('dt.scan.refused', { why }))
}

/** 要一张二维码。失败不自动重发：不知道对方收没收到时重发，可能弄出两份。由使用者再点一次。 */
export async function beginScan(base: string, robotName: string, log: Log, timeoutMs = 12000): Promise<Ticket> {
  const nonce = str((await call(base, 'init', {}, log, timeoutMs)).nonce)
  if (!nonce) { log.say('扫码 init：返回里没有 nonce'); throw told('dt.scan.odd') }
  log.hideSecret(nonce)
  const t0 = Date.now(), name = shortName(robotName)
  const b = await call(base, 'begin', { nonce, mode: 'STREAM', ...(name && { settings: JSON.stringify({ defaultRobotName: name }) }) }, log, timeoutMs)
  const deviceCode = str(b.device_code), url = scanUrl(b.verification_uri_complete); log.hideSecret(deviceCode)
  if (!deviceCode || !url) { log.say(`扫码 begin：${deviceCode ? '二维码地址不是钉钉的 https 网址，没有用它' : '返回里没有 device_code'}`); throw told('dt.scan.odd') }
  const ttl = Number(b.expires_in), gap = Number(b.interval)
  return { deviceCode, url, expiresAt: t0 + (ttl > 0 ? Math.min(ttl, 7200) : 600) * 1000, intervalMs: (gap > 0 ? Math.min(gap, 60) : 5) * 1000 }
}
/** 二维码会让人用钉钉身份去确认，所以只认钉钉自己的 https 网址。 */
export function scanUrl(v: unknown): string {
  const u = URL.parse(str(v)); return u && u.protocol === 'https:' && u.hostname.endsWith('.dingtalk.com') && !u.username && !u.password ? u.href : ''
}
/** 钉钉最多收 64 个字（一个表情算两个），截的时候不能把表情截成半个。 */
export function shortName(s: string): string { let out = ''; for (const c of s.trim()) { if (out.length + c.length > NAME_MAX) break; out += c } return out }

/** 一直问到有结果或过期。只是查询，不会多建机器人，所以断网、对方忙时接着问（等审批可能要很久）。连着不通时，前三次每次都记，以后隔二十次记一次。 */
export async function waitScan(base: string, t: Ticket, onStatus: (s: Middle | null, trouble: Text) => void, signal: AbortSignal, log: Log, timeoutMs = 12000, still: () => void = () => {}, stillMs = 600000): Promise<End> {
  let failed = 0, last = '', stillAt = Date.now()
  for (;;) {
    await new Promise<void>((r) => { const stop = () => { clearTimeout(id); r() }, id = setTimeout(() => { signal.removeEventListener('abort', stop); r() }, t.intervalMs); signal.addEventListener('abort', stop, { once: true }); if (signal.aborted) stop() })
    if (signal.aborted) return { status: 'CANCELLED' }
    if (Date.now() >= t.expiresAt) return { status: 'EXPIRED' }
    if (Date.now() - stillAt >= stillMs) { stillAt = Date.now(); still() } // 码能等两小时，中间也要看得出还在等
    let b: Rec
    try { b = await call(base, 'poll', { device_code: t.deviceCode }, log, timeoutMs, signal, failed >= 3 && failed % 20 !== 0) } catch (e) {
      if (signal.aborted) return { status: 'CANCELLED' }
      if (e instanceof CallError && e.soft) { if (++failed === 3) onStatus(null, e.told); continue }
      return { status: 'ERROR', why: whyOf(e) }
    }
    if (failed) { log.say(`扫码 poll 恢复了，之前连着 ${failed} 次没问成`); if (failed >= 3) onStatus(null, ''); failed = 0 }
    const s = str(b.status).toUpperCase()
    if (isMiddle(s)) { if (s !== last) { log.say(`扫码状态：${s}`); last = s; onStatus(s, '') } continue }
    if (s === 'FAIL') return { status: Date.now() >= t.expiresAt - t.intervalMs ? 'EXPIRED' : 'FAIL' } // 过期后钉钉也会回 FAIL
    if (s === 'EXPIRED') return { status: s }
    const clientId = str(b.client_id), clientSecret = str(b.client_secret); log.hideSecret(clientSecret); log.hideId(clientId); log.hideId(str(b.user_id)); log.hideId(str(b.corp_id))
    if (s === 'SUCCESS' && clientId && clientSecret) return { status: 'SUCCESS', robot: { clientId, clientSecret, userId: str(b.user_id), corpId: str(b.corp_id), name: str(b.robot_name) } }
    log.say(`扫码 poll 的结果看不懂：status=${s.slice(0, 40)}，有 client_id ${!!clientId}，有 client_secret ${!!clientSecret}`)
    return { status: 'ERROR', why: s === 'SUCCESS' ? m('dt.scan.noKeys') : m('dt.scan.odd') }
  }
}
