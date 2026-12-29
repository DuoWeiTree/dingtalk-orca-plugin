// 把回答发回对方找来的那个会话。用钉钉随消息给的临时地址，大约 90 分钟内有效。
import { explain, type Log } from '../log'
import { ofDing } from './stream'
/** unsure：可能其实发到了，所以不重发。 */
export type Sent = { ok: true; key: string; id: string; start: number; at: number } | { ok: false; unsure: boolean; why: string }
export type ReplyTo = { webhook: string; expires: number; atStaffId: string }
const PART = 4500, NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
const looksMarkdown = (s: string): boolean => /(^|\n)\s*(#{1,6} |[-*] |\d+\. |>|```)|\*\*|\|.+\|/.test(s)
/** 太长就拆开，尽量在换行处断。 */
export function split(text: string, max = PART): string[] {
  const out: string[] = []; let s = text
  while (s.length > max) { const nl = s.lastIndexOf('\n', max), at = nl > max / 2 ? nl : /[\uD800-\uDBFF]/.test(s[max - 1]!) ? max - 1 : max; out.push(s.slice(0, at)); s = s.slice(nl === at ? at + 1 : at) }
  return [...out, s]
}
async function post(u: URL, body: object, log: Log): Promise<Sent> {
  const where = u.host + u.pathname
  for (let n = 1; ; n++) {
    const t0 = Date.now(); let why: string, again = false, unsure = false
    try {
      const r = await fetch(u, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
      const j = await r.json().catch((e: Error) => ({ errcode: 'x', errmsg: `返回不是 JSON（${e.name}）` })) as { errcode?: unknown; errmsg?: string; processQueryKey?: string; messageId?: string }
      if (r.ok && !j.errcode) { log.say(`回钉钉成功：${where}，${Date.now() - t0}ms，第 ${n} 次`); return { ok: true, key: j.processQueryKey ?? '', id: j.messageId ?? '', start: t0, at: Date.now() } }
      why = `HTTP ${r.status} errcode=${String(j.errcode ?? '')} ${j.errmsg ?? ''}`; again = r.status === 429; unsure = r.status >= 500 || j.errcode === 'x'
    } catch (e) { const code = (e as { cause?: { code?: string } }).cause?.code ?? ''; why = explain(e); again = NOT_SENT.has(code); unsure = !again }
    log.say(`回钉钉没成功：${where}，${Date.now() - t0}ms，第 ${n} 次，${why}`)
    if (!again || n >= 3) return { ok: false, unsure, why: log.mask(why).slice(0, 200) }
    await new Promise((r) => setTimeout(r, n * 1000))
  }
}
/** 逐段发。onPart 每发成一段叫一次，用来记下来，以后对方引用这句时能找回原文。 */
export async function sendReply(to: ReplyTo, text: string, apiBase: string, log: Log, onPart: (text: string, s: Sent & { ok: true }) => void): Promise<Sent> {
  const u = URL.parse(to.webhook); if (!u) return { ok: false, unsure: false, why: '钉钉没给回复地址' }
  if (!ofDing(u, apiBase, 'https:')) return { ok: false, unsure: false, why: `回复地址不是钉钉的，没有发：${u.host}` }
  if (to.expires && Date.now() > to.expires) return { ok: false, unsure: false, why: '过了钉钉给的回复期限（约 90 分钟）' }
  const md = looksMarkdown(text); let last: Sent = { ok: false, unsure: false, why: '没有内容' }
  for (const [i, part] of split(text).entries()) {
    const at = i === 0 && to.atStaffId ? { at: { atUserIds: [to.atStaffId], isAtAll: false } } : {}
    last = await post(u, md ? { msgtype: 'markdown', markdown: { title: '回答', text: ('at' in at ? `@${to.atStaffId} \n\n` : '') + part }, ...at } : { msgtype: 'text', text: { content: part }, ...at }, log)
    if (!last.ok) return i ? { ok: false, unsure: true, why: `只发出前 ${i} 段：${last.why}` } : last
    onPart(part, last)
  }
  return last
}
