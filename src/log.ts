// 日志：每天一个文件，同时送给 Orca 的插件日志。写出去之前一律打码。
import { appendFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { cat, forLog, inZh, m, type Text } from './text'

/** 把错误说全：类型、信息、错误码，以及一层层的原因。只看 message 会分不清「超时」和「连不上」。日志用，一直是中文。 */
export const explain = (e: unknown): string => inZh(shownError(e))
/** 和 explain 说的一样，是放进界面那一句里的：中文时一字不差，换成英文时「原因」这几个字跟着换。别处来的字先过一遍 mask（打码、截短）。 */
export function shownError(e: unknown, mask: (s: string) => string = (s) => s): Text {
  if (!(e instanceof Error)) return m('log.notError', { what: mask(String(e)) })
  const parts: Text[] = [mask(`${e.name}: ${e.message}`)], code = (e as NodeJS.ErrnoException).code
  if (code) parts.push(`code=${code}`)
  let c = e.cause as (NodeJS.ErrnoException & { address?: string; port?: number; errors?: NodeJS.ErrnoException[] }) | undefined
  for (let i = 0; c && i < 5; i++, c = c.cause as typeof c) {
    parts.push(m('log.cause', { why: mask(`${c.code ?? c.name ?? ''} ${c.message ?? ''}`.trimEnd()) }))
    for (const s of (c.errors ?? []) as { code?: string; address?: string; port?: number }[]) parts.push(`└ ${s.code ?? ''} ${s.address ?? ''}:${s.port ?? ''}`)
  }
  return parts.length === 1 ? parts[0]! : cat(...parts.flatMap((p, n) => (n ? [' | ', p] : [p])))
}
export const head = (s: string): string => s.slice(0, 4) + '…'

export type Log = ReturnType<typeof createLog>
/** 多长时间。只给日志用；给人看的用 text 里的 dur、lasted。 */
export const span = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return forLog(`${h ? `${h} 小时 ` : ''}${h || m ? `${m} 分 ` : ''}${s % 60} 秒`) }
export function createLog(toOrca: (line: string) => void) {
  const secrets = new Set<string>(), ids = new Set<string>()
  let dir = '', broken: Text = ''
  /** 文件夹还没准备好时说的话（哪一版、什么系统），准备好了补写进文件。 */
  const early: string[] = []
  function mask(s: string): string {
    for (const v of secrets) s = s.replaceAll(v, '***').replaceAll(JSON.stringify(v).slice(1, -1), '***').replaceAll(encodeURIComponent(v), '***')
    for (const v of ids) s = s.replaceAll(v, head(v))
    return s.replace(/("?(?:access_?token|client_?secret|app_?secret|ticket|session)"?\s*[:=]\s*"?)[^"\s,}&]+/gi, '$1***')
  }
  function say(text: string): void {
    const line = mask(text), now = new Date()
    toOrca(line)
    write(now, `${now.toISOString()} ${line.replace(/\r?\n/g, ' ⏎ ')}\n`)
  }
  function write(now: Date, text: string): void {
    if (!dir) { if (early.length < 50) early.push(text); return }
    try { appendFileSync(path.join(dir, `${now.toISOString().slice(0, 10)}.log`), text, { mode: 0o600 }); broken = '' }
    catch (e) { if (!broken) toOrca(forLog(`日志写不进文件：${dir}，${explain(e)}`)); broken = shownError(e) }
  }
  return {
    say, mask,
    /** 密钥、令牌：永远写成 ***。 */
    hideSecret(v: string) { if (v) secrets.add(v) },
    /** 机器人和人员的 ID：只留前 4 位。 */
    hideId(v: string) { if (v.length > 4) ids.add(v) },
    /** 文件夹准备好以后，开始往文件里写，并清掉过期的。 */
    open(folder: string, keepDays: number) {
      dir = folder
      if (early.length) write(new Date(), early.splice(0).join(''))
      const oldest = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10)
      try { for (const f of readdirSync(dir)) if (/^\d{4}-\d\d-\d\d\.log$/.test(f) && f.slice(0, 10) < oldest) { rmSync(path.join(dir, f)); say(`清掉过期日志 ${f}`) } }
      catch (e) { say(`清理过期日志失败：${dir}，${explain(e)}`) }
    },
    /** 日志文件写不进去时的原因；正常是空的。 */
    problem: (): Text => broken
  }
}
