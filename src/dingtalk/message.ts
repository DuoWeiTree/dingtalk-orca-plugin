// 把钉钉的原始消息变成统一的样子。发送人只取钉钉给的，不看正文里自称是谁。
// 正文里的 [图片]、[文件：…] 这些是收到的时候照当时的语言写进去的，以后不改；附件的叫法（label）是「哪一句」，写信的时候才照语言写。
import { forLog, m, t, zhOnly, type Text } from '../text'
import type { Raw } from './stream'
export type Attach = { code: string; label: Text; name?: string }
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
  const c = obj(content), rich = pieces(c.richText).map((x) => first(x.text, x.content) || (x.downloadCode ? t('dt.msg.image') : '')).join('')
  return first(c.text, c.content, rich, c.recognition, c.fileName && t('dt.msg.file', { name: str(c.fileName) }), c.summary, c.title)
}
export function readMessage(d: Raw): Incoming | string {
  const id = str(d.msgId), conversationId = str(d.conversationId), staffId = str(d.senderStaffId), key = staffId || (str(d.senderId) && zhOnly(`外部:${str(d.senderId)}`))
  if (!id || !conversationId || !key) return forLog(`缺 ${[!id && 'msgId', !conversationId && 'conversationId', !key && '发送人'].filter(Boolean).join('、')}`)
  const type = str(d.msgtype), c = obj(d.content), tx = obj(d.text), attach: Attach[] = [], image = t('dt.msg.image'), add = (code: unknown, label: Text, name?: string) => { if (str(code)) attach.push({ code: str(code), label, ...(name && { name }) }) }
  let text = typeof tx.content === 'string' ? tx.content : '', hasMedia = type !== 'text'
  if (type === 'picture') { text = image; add(c.downloadCode, m('dt.label.image')) }
  else if (type === 'file') { const n = str(c.fileName) || t('dt.noName'); text = t('dt.msg.file', { name: n }); add(c.downloadCode, m('dt.label.file', { name: n }), str(c.fileName)) }
  else if (type === 'audio') text = t('dt.msg.voice', { text: str(c.recognition) })
  else if (type === 'video') { text = t('dt.msg.video'); add(c.downloadCode, m('dt.label.video'), `${t('dt.media.video')}.${str(c.videoType) || 'mp4'}`) }
  else if (type === 'richText') { const p = pieces(c.richText); text = p.map((x) => (typeof x.text === 'string' ? x.text : x.downloadCode || x.type === 'picture' ? image : '')).join(''); hasMedia = p.some((x) => !x.text); for (const x of p) add(x.downloadCode, m('dt.label.image')) }
  else if (type !== 'text') text = t('dt.msg.other', { type: type || t('dt.msg.noType'), text: first(c.title, c.text) })
  const r = tx.repliedMsg ?? c.repliedMsg, q = obj(r), qc = obj(q.content), robotKey = str(d.originalProcessQueryKey)
  const quote: QuoteHint | null = tx.isReplyMsg || r ? { id: first(q.msgId, d.originalMsgId), key: robotKey, at: Number(q.createdAt) || 0, given: quotedText(q.content), mine: !!robotKey || (!!q.senderId && q.senderId === d.chatbotUserId), ...(str(qc.downloadCode) && { attach: { code: str(qc.downloadCode), label: m('dt.label.quoted'), ...(str(qc.fileName) && { name: str(qc.fileName) }) } }) } : null
  return { id, conversationId, isGroup: d.conversationType === '2', groupName: str(d.conversationTitle), mentionsMe: d.isInAtList === true, sender: { staffId, key, name: str(d.senderNick) || t('dt.noName'), corpId: str(d.senderCorpId) }, text: text.trim(), hasMedia, attach, quote, at: Number(d.createAt) || Date.now(), webhook: str(d.sessionWebhook), expires: Number(d.sessionWebhookExpiredTime) || 0, robotCode: str(d.robotCode) }
}
