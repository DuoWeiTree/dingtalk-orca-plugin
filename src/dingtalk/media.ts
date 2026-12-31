// 下载别人发给机器人的图片和文件。两步：下载码 → 临时地址 → 存到本机。大小有上限，边下边数，超了就删掉。
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'
import { explain, type Log } from '../log'
import { forLog, inZh, m, t, type Text } from '../text'
import { ApiError, type Api } from './api'
import type { Attach } from './message'
const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'application/pdf': '.pdf' }
const mb = (n: number): string => (n / 1048576).toFixed(1)
/** label、why 会写进给 bot 的信，也会存下来：是「哪一句」，写信的时候才照语言写；旧版存下的是写好的字，照原样。 */
export type Got = { label: Text; file?: string; why?: Text }
export type Media = ReturnType<typeof createMedia>
export function createMedia(o: { api: Api; clientId: string; dir: string; maxBytes: () => number; log: Log }) {
  const { log, dir, api } = o
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  async function download(a: Attach, robotCode: string, messageId: string): Promise<string> {
    const url = (await api.call(forLog('换下载地址'), '/v1.0/robot/messageFiles/download', { robotCode: robotCode || o.clientId, downloadCode: a.code })).downloadUrl
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new ApiError(forLog('换下载地址：返回里没有可用地址'), m('dt.media.noUrl'))
    const max = o.maxBytes(), r = await api.ask(forLog('下载'), url, {}, 90000), big = (n: number) => new ApiError(forLog(`文件太大：${mb(n)}MB，上限 ${mb(max)}MB`), m('dt.media.tooBig', { mb: mb(max) })), size = Number(r.headers.get('content-length')) || 0
    if (size > max) { await r.body?.cancel(); throw big(size) }
    const clean = path.basename((a.name ?? '').replaceAll('\\', '/')).replace(/[\x00-\x1f<>:"|?*\s]+/g, '_').replace(/^\.+/, '').slice(-80) || t('dt.media.image') + (EXT[r.headers.get('content-type')?.split(';')[0] ?? ''] ?? '.png')
    const file = path.join(dir, `${createHash('sha1').update(messageId + a.code).digest('hex').slice(0, 10)}-${clean}`), t0 = Date.now(); let got = 0
    try {
      const f = await open(file, 'w', 0o600)
      try { if (r.body) for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) { got += b.length; if (got > max) throw big(got); await f.write(b) } } finally { await f.close() }
    } catch (e) { rmSync(file, { force: true }); throw e instanceof ApiError ? e : new ApiError(forLog(`存文件失败：${clean}，已收 ${got} 字节，${Date.now() - t0}ms`), m('dt.media.cut'), {}, e) }
    log.say(`附件存好：${got} 字节，${Date.now() - t0}ms`); return file
  }
  return {
    /** 不抛错：成不成都说清楚，照实告诉 bot。 */
    async get(a: Attach, robotCode: string, messageId: string): Promise<Got> {
      try { return { label: a.label, file: await download(a, robotCode, messageId) } } catch (e) { log.say(`${inZh(a.label)}下载失败：${explain(e)}`); return { label: a.label, why: e instanceof ApiError ? e.short : m('dt.media.failed') } }
    },
    clean(days: number): void { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (Date.now() - statSync(p).mtimeMs > days * 86400000) { rmSync(p, { force: true }); log.say(`清掉 ${days} 天前的附件`) } } }
  }
}
