// 小型的 WebSocket 客户端，只做用得到的几样。为什么自己写：Node 自带的那个不能主动探测（发 ping、看 pong），断网了要很久才知道。
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import https from 'node:https'
import type { Socket } from 'node:net'
import { forLog } from '../text'
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', MAX = 16 * 1048576
export type WsEvents = { open(): void; text(s: string): void; /** 收到任何东西都叫一次，包括 pong。 */ alive(): void; pong(): void; /** 只叫一次。error 是网络那头的错。 */ close(code: number, reason: string, error?: Error): void }
export type Ws = { send(s: string): void; ping(): void; close(): void }
export function openWs(url: string, on: WsEvents): Ws {
  const u = new URL(url), key = randomBytes(16).toString('base64'); let sock: Socket | null = null, over = false, buf: Buffer = Buffer.alloc(0), parts: Buffer[] = [], kind = 0, size = 0
  const end = (code: number, reason: string, error?: Error): void => { if (over) return; over = true; sock?.destroy(); req.destroy(); on.close(code, reason, error) }
  const write = (op: number, body: Buffer): void => {
    if (!sock || over || sock.destroyed) return
    const n = body.length, head = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : n < 65536 ? Buffer.from([0x80 | op, 0xfe, n >> 8, n & 255]) : Buffer.alloc(10); if (n >= 65536) { head[0] = 0x80 | op; head[1] = 0xff; head.writeBigUInt64BE(BigInt(n), 2) }
    const mask = randomBytes(4), out = Buffer.from(body); for (let i = 0; i < n; i++) out[i] = out[i]! ^ mask[i & 3]!
    sock.write(Buffer.concat([head, mask, out]))
  }
  function read(d: Buffer): void {
    on.alive(); buf = buf.length ? Buffer.concat([buf, d]) : d
    while (!over && buf.length >= 2) {
      const fin = !!(buf[0]! & 0x80), op = buf[0]! & 15, small = buf[1]! & 127, at = small === 126 ? 4 : small === 127 ? 10 : 2; if (buf.length < at) return
      const n = small === 126 ? buf.readUInt16BE(2) : small === 127 ? Number(buf.readBigUInt64BE(2)) : small
      if (buf[0]! & 0x70 || buf[1]! & 0x80) { end(1002, forLog('对方发来的格式不对')); return }
      if (n + size > MAX) { end(1009, forLog(`对方发来的一条太长：${n + size} 字节`)); return }
      if (buf.length < at + n) return
      const body = Buffer.from(buf.subarray(at, at + n)); buf = buf.subarray(at + n)
      if (op === 9) write(10, body)
      else if (op === 10) on.pong()
      else if (op === 8) { const code = n >= 2 ? body.readUInt16BE(0) : 1005; write(8, body.subarray(0, 2)); end(code, body.subarray(2).toString('utf8')) }
      else if (op <= 2) { // 长的会拆成几段，收齐了再交
        if (op) { kind = op; parts = []; size = 0 }
        parts.push(body); size += n; if (!fin) continue
        const whole = Buffer.concat(parts); parts = []; size = 0; if (kind === 1 || kind === 2) on.text(whole.toString('utf8'))
      } else end(1002, forLog(`对方发来不认识的类型 ${op}`))
    }
  }
  const secure = u.protocol === 'wss:', req = (secure ? https : http).request({ hostname: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || (secure ? 443 : 80), path: u.pathname + u.search, agent: false, headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': key } })
  req.on('error', (e) => end(1006, '', e)).on('response', (r) => { r.resume(); end(1006, forLog(`对方没有接受长连接，HTTP ${r.statusCode}`)) }).on('upgrade', (r, s: Socket, first: Buffer) => {
    if (over) { s.destroy(); return }
    sock = s; s.setNoDelay(true); s.on('error', (e) => end(1006, '', e)).on('close', () => end(1006, forLog('对方没打招呼就断了'))).on('end', () => end(1006, forLog('对方没打招呼就断了')))
    if (r.statusCode !== 101 || r.headers['sec-websocket-accept'] !== createHash('sha1').update(key + GUID).digest('base64')) { end(1006, forLog('对方的回应不像长连接')); return }
    on.open(); s.on('data', read); if (first.length) read(first)
  })
  req.end()
  return {
    send: (s) => write(1, Buffer.from(s)), ping: () => write(9, Buffer.alloc(0)),
    /** 自己要断：说一声再断，不再叫 close。 */
    close(): void { if (over) return; over = true; if (!sock) { req.destroy(); return } const s = sock; over = false; write(8, Buffer.from([3, 232])); over = true; s.end(); setTimeout(() => s.destroy(), 1000).unref() }
  }
}
