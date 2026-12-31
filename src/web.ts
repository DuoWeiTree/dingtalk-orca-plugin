// 本机网页：放复杂设置。只在这台电脑上能打开，地址里带一次性口令；Orca 一关就没了。
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { explain, type Log } from './log'
import { forLog, inZh, m, say, type Msg } from './text'
/** 口令一分钟内有效，只能用一次；换来的通行证只留在那个浏览器标签页里。 */
const TICKET_MS = 60000, BODY_MAX = 65536
const FILES: Record<string, [file: string, type: string]> = { '/': ['web.html', 'text/html'], '/theme.css': ['theme.css', 'text/css'], '/web.css': ['web.css', 'text/css'], '/web.js': ['web.js', 'text/javascript'], '/web-view.js': ['web-view.js', 'text/javascript'], '/common.js': ['common.js', 'text/javascript'], '/i18n/text.js': ['i18n/text.js', 'text/javascript'], '/i18n/zh.js': ['i18n/zh.js', 'text/javascript'], '/i18n/en.js': ['i18n/en.js', 'text/javascript'] }
const HEADERS = {
  'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
}
export type WebOptions = {
  /** 网页文件在哪。 */
  dir: string; log: Log
  /** 插件是哪一版。每个回应都带着，页面用不了的时候也写得出来。 */
  version?: string
  /** 版本号没变就不用再给一遍。 */
  state(): { v: number; body: unknown }
  /** 网页上的操作。不认识的名字返回 undefined。 */
  act(name: string, input: unknown): Promise<unknown> | undefined
}
export type Web = ReturnType<typeof createWeb>
export function createWeb(o: WebOptions) {
  const HEAD = { ...HEADERS, ...(/^[\w.+-]{1,40}$/.test(o.version ?? '') && { 'x-version': o.version }) }, { log } = o, tickets = new Map<string, number>(), passes = new Set<string>(); let srv: http.Server | null = null, starting: Promise<number> | null = null
  const token = (): string => { const t = randomBytes(24).toString('base64url'); log.hideSecret(t); return t }
  async function body(q: http.IncomingMessage): Promise<string> { const got: Buffer[] = []; let n = 0; for await (const d of q as AsyncIterable<Buffer>) { if ((n += d.length) > BODY_MAX) throw new Error(forLog('发来的内容太大')); got.push(d) } return Buffer.concat(got).toString('utf8') }
  async function handle(q: http.IncomingMessage, r: http.ServerResponse, here: string): Promise<void> {
    const send = (code: number, x: string, type = 'text/plain'): void => { r.writeHead(code, { ...HEAD, 'content-type': `${type}; charset=utf-8` }).end(x) }, url = new URL(q.url ?? '/', `http://${here}`), at = url.pathname
    const refuse = (code: number, why: Msg | string): void => { log.say(`本机网页拒绝了一次访问：${q.method} ${at}，${inZh(why)}`); q.resume(); send(code, say(why)) }
    if (q.headers.host !== here) return refuse(403, m('server.badHost')) // 挡住把别的域名指到本机的网页
    if (q.headers.origin && q.headers.origin !== `http://${here}`) return refuse(403, m('server.badOrigin'))
    if (q.method === 'GET' && Object.hasOwn(FILES, at)) { const [f, type] = FILES[at]!; return send(200, await readFile(path.join(o.dir, f), 'utf8'), type) }
    if (q.method === 'POST' && at === '/login') { const t = await body(q), until = tickets.get(t); tickets.delete(t); if (!until || until < Date.now()) return refuse(401, m('server.ticketUsed')); const p = token(); passes.add(p); return send(200, p) }
    if (!passes.has(String(q.headers['x-pass'] ?? ''))) return refuse(401, m('server.noPass'))
    if (q.method === 'GET' && at === '/api/state') { const s = o.state(); if (url.searchParams.get('v') === String(s.v)) { r.writeHead(204, HEAD).end(); return } return send(200, JSON.stringify({ v: s.v, ...(s.body as object) }), 'application/json') }
    if (q.method === 'POST' && at.startsWith('/api/')) {
      let input: unknown; try { input = JSON.parse(await body(q) || '{}') } catch (e) { return refuse(400, e instanceof SyntaxError ? m('server.notJson') : (e as Error).message) } // 语法错误的原文会带出填的内容，不照抄
      const p = o.act(at.slice(5), input); return p ? send(200, JSON.stringify(await p), 'application/json') : refuse(404, m('server.noAction'))
    }
    refuse(404, m('server.noPage'))
  }
  const start = (): Promise<number> => starting ??= new Promise<number>((done, no) => {
    const s = http.createServer((q, r) => { handle(q, r, `127.0.0.1:${(s.address() as AddressInfo | null)?.port}`).catch((e: unknown) => { log.say(`本机网页出错：${q.method} ${q.url?.split('?')[0]}，${explain(e)}`); if (!r.headersSent) r.writeHead(500, HEAD); r.end() }) })
    s.once('error', (e) => { starting = null; no(e) }); s.listen(0, '127.0.0.1', () => { srv = s; const { port } = s.address() as AddressInfo; log.say(`本机网页开好了：127.0.0.1，端口 ${port}`); done(port) })
  })
  return {
    /** 一个新的地址。where 是要直接打开的位置，例如 tab=events。 */
    async link(where: Record<string, string>): Promise<string> { const port = await start(), t = token(), now = Date.now(); for (const [k, until] of tickets) if (until < now) tickets.delete(k); tickets.set(t, now + TICKET_MS); return `http://127.0.0.1:${port}/#${new URLSearchParams({ key: t, ...where })}` },
    async stop(): Promise<void> { const s = srv; srv = null; passes.clear(); tickets.clear(); if (!s) return; s.closeAllConnections(); await new Promise<void>((r) => { s.close(() => r()) }) }
  }
}
