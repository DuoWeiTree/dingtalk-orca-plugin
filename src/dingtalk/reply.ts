// 把回答发回对方找来的那个会话。用钉钉随消息给的临时地址，大约 90 分钟内有效。
import { shownError, type Log } from '../log'
import { cat, inZh, m, t, type Text } from '../text'
import { ofDing } from './stream'
/** unsure：可能其实发到了，所以不重发。why 会到界面上：钉钉的原话照原样，自己写的说明是「哪一句」。 */
export type Sent = { ok: true; key: string; id: string; start: number; at: number } | { ok: false; unsure: boolean; why: Text }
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
    const t0 = Date.now(); let why: Text, again = false, unsure = false
    try {
      const r = await fetch(u, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
      const j = await r.json().catch((e: Error) => ({ errcode: 'x', odd: e.name })) as { errcode?: unknown; errmsg?: string; processQueryKey?: string; messageId?: string; /** 返回的不是 JSON 时，解析出的错误类型。 */ odd?: string }
      if (r.ok && !j.errcode) { log.say(`回钉钉成功：${where}，${Date.now() - t0}ms，第 ${n} 次`); return { ok: true, key: j.processQueryKey ?? '', id: j.messageId ?? '', start: t0, at: Date.now() } }
      why = j.odd ? cat(`HTTP ${r.status} errcode=x `, m('dt.notJson', { name: j.odd })) : `HTTP ${r.status} errcode=${String(j.errcode ?? '')} ${j.errmsg ?? ''}`; again = r.status === 429; unsure = r.status >= 500 || j.errcode === 'x'
    } catch (e) { const code = (e as { cause?: { code?: string } }).cause?.code ?? ''; why = shownError(e, (s) => log.mask(s).slice(0, 200)); again = NOT_SENT.has(code); unsure = !again }
    log.say(`回钉钉没成功：${where}，${Date.now() - t0}ms，第 ${n} 次，${inZh(why)}`)
    if (!again || n >= 3) return { ok: false, unsure, why: typeof why === 'string' ? log.mask(why).slice(0, 200) : why }
    await new Promise((r) => setTimeout(r, n * 1000))
  }
}
/** 逐段发。onPart 每发成一段叫一次，用来记下来，以后对方引用这句时能找回原文。 */
export async function sendReply(to: ReplyTo, text: string, apiBase: string, log: Log, onPart: (text: string, s: Sent & { ok: true }) => void): Promise<Sent> {
  const u = URL.parse(to.webhook); if (!u) return { ok: false, unsure: false, why: m('dt.reply.noHook') }
  if (!ofDing(u, apiBase, 'https:')) return { ok: false, unsure: false, why: m('dt.reply.foreign', { host: u.host }) }
  if (to.expires && Date.now() > to.expires) return { ok: false, unsure: false, why: m('dt.reply.expired') }
  const md = looksMarkdown(text); let last: Sent = { ok: false, unsure: false, why: m('dt.reply.empty') }
  for (const [i, part] of split(text).entries()) {
    const at = i === 0 && to.atStaffId ? { at: { atUserIds: [to.atStaffId], isAtAll: false } } : {}
    last = await post(u, md ? { msgtype: 'markdown', markdown: { title: t('dt.reply.title'), text: ('at' in at ? `@${to.atStaffId} \n\n` : '') + part }, ...at } : { msgtype: 'text', text: { content: part }, ...at }, log)
    if (!last.ok) return i ? { ok: false, unsure: true, why: m('dt.reply.partly', { n: i, why: last.why }) } : last
    onPart(part, last)
  }
  return last
}
