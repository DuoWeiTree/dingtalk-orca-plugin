// 把钉钉的原始消息变成统一的样子。发送人只取钉钉给的，不看正文里自称是谁。
import type { Raw } from './stream'
export type Attach = { code: string; label: string; name?: string }
/** 引用：钉钉给的线索，原文要到消息记录里去找。 */
export type QuoteHint = { id: string; key: string; at: number; given: string; mine: boolean; attach?: Attach }
export type Incoming = {
  id: string; conversationId: string; isGroup: boolean; groupName: string; mentionsMe: boolean
  /** staffId 是空的：不在本组织里的人。key 用来区分人，总有值。 */
  sender: { staffId: string; key: string; name: string; /** 发送人在哪家公司，没给就是空的。 */ corpId: string }
  text: string; hasMedia: boolean; attach: Attach[]; quote: QuoteHint | null; at: number
  /** 钉钉给的临时回复地址和到期时间。 */
  webhook: string; expires: number; robotCode: string
}
const obj = (v: unknown): Raw => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Raw : {}), str = (v: unknown): string => (typeof v === 'string' ? v.trim() : ''), first = (...v: unknown[]): string => v.map(str).find(Boolean) ?? ''
type Piece = { text?: unknown; content?: unknown; downloadCode?: unknown; type?: unknown }
const pieces = (v: unknown): Piece[] => (Array.isArray(v) ? v.map(obj) : [])
/** 从引用内容里取文字。字段名有好几种，都试一遍。 */
export function quotedText(content: unknown): string {
  if (typeof content === 'string') return content.trim()
  const c = obj(content), rich = pieces(c.richText).map((x) => first(x.text, x.content) || (x.downloadCode ? '[图片]' : '')).join('')
  return first(c.text, c.content, rich, c.recognition, c.fileName && `[文件：${str(c.fileName)}]`, c.summary, c.title)
}
export function readMessage(d: Raw): Incoming | string {
  const id = str(d.msgId), conversationId = str(d.conversationId), staffId = str(d.senderStaffId), key = staffId || (str(d.senderId) && `外部:${str(d.senderId)}`)
  if (!id || !conversationId || !key) return `缺 ${[!id && 'msgId', !conversationId && 'conversationId', !key && '发送人'].filter(Boolean).join('、')}`
  const t = str(d.msgtype), c = obj(d.content), tx = obj(d.text), attach: Attach[] = [], add = (code: unknown, label: string, name?: string) => { if (str(code)) attach.push({ code: str(code), label, ...(name && { name }) }) }
  let text = typeof tx.content === 'string' ? tx.content : '', hasMedia = t !== 'text'
  if (t === 'picture') { text = '[图片]'; add(c.downloadCode, '图片') }
  else if (t === 'file') { const n = str(c.fileName) || '没有名字'; text = `[文件：${n}]`; add(c.downloadCode, `文件「${n}」`, str(c.fileName)) }
  else if (t === 'audio') text = `[语音] ${str(c.recognition)}`
  else if (t === 'video') { text = '[视频]'; add(c.downloadCode, '视频', `视频.${str(c.videoType) || 'mp4'}`) }
  else if (t === 'richText') { const p = pieces(c.richText); text = p.map((x) => (typeof x.text === 'string' ? x.text : x.downloadCode || x.type === 'picture' ? '[图片]' : '')).join(''); hasMedia = p.some((x) => !x.text); for (const x of p) add(x.downloadCode, '图片') }
  else if (t !== 'text') text = `[${t || '没写类型'} 消息] ${first(c.title, c.text)}`
  const r = tx.repliedMsg ?? c.repliedMsg, q = obj(r), qc = obj(q.content), robotKey = str(d.originalProcessQueryKey)
  const quote: QuoteHint | null = tx.isReplyMsg || r ? { id: first(q.msgId, d.originalMsgId), key: robotKey, at: Number(q.createdAt) || 0, given: quotedText(q.content), mine: !!robotKey || (!!q.senderId && q.senderId === d.chatbotUserId), ...(str(qc.downloadCode) && { attach: { code: str(qc.downloadCode), label: '引用里的附件', ...(str(qc.fileName) && { name: str(qc.fileName) }) } }) } : null
  return { id, conversationId, isGroup: d.conversationType === '2', groupName: str(d.conversationTitle), mentionsMe: d.isInAtList === true, sender: { staffId, key, name: str(d.senderNick) || '没有名字', corpId: str(d.senderCorpId) }, text: text.trim(), hasMedia, attach, quote, at: Number(d.createAt) || Date.now(), webhook: str(d.sessionWebhook), expires: Number(d.sessionWebhookExpiredTime) || 0, robotCode: str(d.robotCode) }
}
