// 往钉钉发图片和文件。两步：上传，换来一个编号 → 用机器人把它发到正在聊的那个会话。
import type { Log } from '../log'
import { ApiError, sortOf, type Api } from './api'
export type SendTo = { conv: string; group: boolean; staffId: string; robotCode: string }
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', bmp: 'image/bmp', pdf: 'application/pdf', zip: 'application/zip' }
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
/** 发成了返回钉钉给的编号，对方引用时用来找回。没发成就抛 ApiError。 */
export async function sendFile(o: { api: Api; uploadBase: string; clientId: string; log: Log }, to: SendTo, f: { name: string; ext: string; image: boolean; data: Buffer }): Promise<string> {
  const { api } = o, type = f.image ? 'image' : 'file'
  const mediaId = await api.withToken(async (token) => {
    const form = new FormData(); form.set('type', type); form.set('media', new Blob([new Uint8Array(f.data)], { type: TYPES[f.ext] ?? 'application/octet-stream' }), f.name)
    const r = await api.ask('上传文件', `${o.uploadBase.replace(/\/+$/, '')}/media/upload?access_token=${encodeURIComponent(token)}&type=${type}`, { method: 'POST', redirect: 'error', body: form }, 90000)
    const j = await r.json().catch((e: Error) => ({ errcode: 'x', errmsg: `返回不是 JSON（${e.name}）` })) as { errcode?: unknown; errmsg?: string; sub_code?: unknown; sub_msg?: string; media_id?: unknown }
    if (j.errcode || typeof j.media_id !== 'string') { // 老接口出错也是 HTTP 200，要看里面；88 是总称，细的在 sub_code
      const code = String(j.sub_code ?? j.errcode ?? '没有编号'), said = j.sub_msg ?? j.errmsg ?? ''; throw new ApiError(`上传文件没成功：errcode=${code} ${said}`, said || `错误码 ${code}`, { status: 200, code, said, sort: sortOf(200, code, said) })
    }
    return j.media_id
  })
  const msg = f.image ? { msgKey: 'sampleImageMsg', msgParam: JSON.stringify({ photoURL: mediaId }) } : { msgKey: 'sampleFile', msgParam: JSON.stringify({ mediaId, fileName: f.name, fileType: f.ext }) }, robotCode = to.robotCode || o.clientId
  if (!to.group && !to.staffId) throw new ApiError('发文件：没有对方的人员 ID', '对方不在本组织里，钉钉不让机器人单独发给他')
  const r = to.group ? await api.call('把文件发到群里', '/v1.0/robot/groupMessages/send', { ...msg, robotCode, openConversationId: to.conv }, true) : await api.call('把文件发到单聊', '/v1.0/robot/oToMessages/batchSend', { ...msg, robotCode, userIds: [to.staffId] }, true)
  // 单聊那个接口，发不到也可能回「成功」，要看这两个名单
  if (list(r.flowControlledStaffIdList).includes(to.staffId)) throw new ApiError('把文件发到单聊没成功：被限流', '发得太频繁，钉钉没让发', { code: 'flowControlled', sort: 'busy' })
  if (list(r.invalidStaffIdList).includes(to.staffId)) throw new ApiError('把文件发到单聊没成功：对方的 ID 无效', '钉钉说找不到对方这个人', { code: 'invalidStaffId', sort: 'other' })
  return typeof r.processQueryKey === 'string' ? r.processQueryKey : ''
}
