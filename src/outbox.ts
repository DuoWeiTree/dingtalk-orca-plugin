// bot 要发的图片和文件：从回答里认出记号，再逐个检查能不能发。只有 bot 自己文件夹里的能发；先解开链接，再判断在不在里面。
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { userHome } from './home'
import { list, m, t, type Text } from './text'
/** 以钉钉官方文档为准：「上传媒体文件」写了大小和能上传的格式，「消息发送与接收类型」写了文件消息支持的格式。两边都写了的才发。 */
export const SEND_MAX_MB = 20, IMAGES = ['jpg', 'jpeg', 'png', 'gif', 'bmp'], DOCS = ['pdf', 'doc', 'docx', 'xlsx', 'zip', 'rar'], FILES_AT_ONCE = 5
/** 能发什么，写进给 bot 的信。用的时候才取，照当时的语言。 */
export const canSend = (): string => t('outbox.canSend', { images: list(IMAGES), docs: list(DOCS), mb: SEND_MAX_MB, n: FILES_AT_ONCE })
/** bot 自己的设置和笔记，在哪一层都不发；memory、skills 是最外面那两个文件夹。 */
const OWN = new Set(['soul.md', 'memory.md', 'agents.md', 'claude.md', 'bot.json']), OWN_DIRS = new Set(['memory', 'skills'])
/** 记号里带一个编号，每个连接不一样，对方看不到。这样对方在话里写记号、bot 又照抄出来时，不会当真。 */
export const newTag = (): string => randomBytes(3).toString('hex')
export const markOf = (tag: string, file: string): string => `[[DINGTALK-FILE-${tag}: ${file}]]`
/** 从回答里拿走记号那几行。记号要单独占一行。odd：有像记号、但编号不对的，当普通文字。 */
export function takeFiles(text: string, tag: string): { text: string; files: string[]; odd: boolean } {
  const files: string[] = [], keep = text.split('\n').filter((l) => {
    const hit = l.match(/^[\s>*`-]*\[\[DINGTALK-FILE-(\w+)\s*[:：]\s*(.+?)\s*\]\][\s*`]*$/); if (!hit || hit[1] !== tag) return true
    const f = hit[2]!.replace(/^(["'`「])(.*)["'`」]$/, '$2').trim(); if (f && !files.includes(f)) files.push(f); return false
  }).join('\n')
  return { text: files.length ? keep.replace(/\n{3,}/g, '\n\n').trim() : text, files, odd: keep.includes('[[DINGTALK-FILE') }
}
/** rel 是相对 bot 文件夹的位置，写日志用；why 是能给对方看的原因，是「哪一句」，回给对方的时候才照语言写。 */
export type Picked = { ok: true; rel: string; name: string; ext: string; image: boolean; data: Buffer } | { ok: false; rel: string; name: string; why: Text }
const inside = (rel: string): boolean => !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
const mb = (n: number): string => `${(n / 1048576).toFixed(1)} MB`, tooBig = (n: number): Text => m('outbox.tooBig', { size: mb(n), max: SEND_MAX_MB })
export async function pickFile(folder: string, asked: string): Promise<Picked> {
  const want = path.resolve(folder, asked.replace(/^~(?=[\\/])/, userHome())), base = await realpath(folder), name = path.basename(want); let rel = path.relative(folder, want)
  const no = (why: Text): Picked => ({ ok: false, rel, name, why })
  let real: string; try { real = await realpath(want) } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? '', out = !inside(rel) && !inside(path.relative(base, want)); return no(out ? m('outbox.outside') : code === 'ENOENT' || code === 'ENOTDIR' ? m('outbox.notFound') : m('outbox.cantOpen', { code })) // 在外面的不说有没有，免得被拿来试探
  }
  rel = path.relative(base, real); if (!inside(rel)) return no(m('outbox.outside'))
  const parts = rel.split(path.sep), low = parts.map((x) => x.toLowerCase())
  if (parts.some((x) => x.startsWith('.')) || OWN.has(low.at(-1)!) || OWN_DIRS.has(low[0]!)) return no(m('outbox.own'))
  const st = await stat(real); if (!st.isFile()) return no(m('outbox.notFile'))
  if (st.nlink > 1) return no(m('outbox.hardLink')) // 硬链接解不开，看不出另一头在哪
  const ext = path.extname(real).slice(1).toLowerCase(), image = IMAGES.includes(ext)
  if (!image && !DOCS.includes(ext)) return no(m('outbox.badType', { ext: ext ? '.' + ext : m('outbox.noExt'), all: list([...IMAGES, ...DOCS]) }))
  if (!st.size) return no(m('outbox.empty'))
  if (st.size > SEND_MAX_MB * 1048576) return no(tooBig(st.size))
  try {
    const f = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try {
      const now = await f.stat(); if (now.ino !== st.ino || now.dev !== st.dev || await realpath(real) !== real) return no(m('outbox.swapped')) // 检查完又被换成别的，不能发
      const data = await f.readFile(); if (data.length > SEND_MAX_MB * 1048576) return no(tooBig(data.length))
      return { ok: true, rel, name: path.basename(real), ext, image, data }
    } finally { await f.close() }
  } catch (e) { return no(m('outbox.cantOpen', { code: (e as NodeJS.ErrnoException).code ?? (e as Error).name })) }
}
