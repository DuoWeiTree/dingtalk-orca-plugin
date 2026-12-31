import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net, { type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { localize } from '../src/ui/i18n/text.js'
// 界面语言：测试里固定中文，不跟这台电脑的系统语言走；要看英文的测试自己换，用完换回来
process.env.LC_ALL = 'zh_CN.UTF-8'
/** 后台给的情况，照中文写成字，和面板收到以后一样。 */
export const seen = <T>(x: T) => localize(x, 'zh')
// 测试里不许碰到这台电脑上真的 Orca：把能找到它的地方都去掉。没给假命令的，就该是「找不到」
process.env.PATH = [path.dirname(process.execPath), ...(process.env.PATH ?? '').split(path.delimiter)].filter((d) => d && !(process.platform === 'linux' ? ['orca-ide'] : ['orca-ide', 'orca', 'orca.exe', 'orca.cmd']).some((n) => existsSync(path.join(d, n)))).join(path.delimiter)
const made: string[] = []
process.on('exit', () => { for (const d of made) rmSync(d, { recursive: true, force: true }) })
export const tmp = (): string => { const d = mkdtempSync(path.join(tmpdir(), 'dingtalk-plugin-test-')); made.push(d); return d }
// 也不许盯着真的 bot 文件夹、打开真的浏览器：换成空文件夹和假命令。假浏览器只把网址记下来；fail 这个文件在，就说打不开
process.env.ORCA_USER_DATA_PATH = tmp()
// 也不许找到真的 dws、动真的钉钉登录：home 换成空的，能找到 dws 的地方都去掉。假 dws 要用设置里的 dwsCli 指定，没指定就从连不上的地址下载
process.env.HOME = tmp(); const NODE = process.env.PATH!.split(path.delimiter).map((d) => path.join(d, 'node')).find(existsSync), BIN = tmp(); if (NODE) symlinkSync(NODE, path.join(BIN, 'node'))
process.env.PATH = [BIN, ...process.env.PATH!.split(path.delimiter).filter((d) => !existsSync(path.join(d, 'dws')))].join(path.delimiter)
// 也不许去看这台电脑上真的在运行的程序：换成空文件夹
export const PROC = process.env.DINGTALK_ORCA_PROC = tmp(); delete process.env.DWS_CONFIG_DIR
// 也不许去连真的钉钉看网络通不通：换成本机的一个端口。netDown 关掉它，就是没网
const gate = net.createServer((s) => s.destroy()); await new Promise<void>((r) => gate.listen(0, '127.0.0.1', r)); gate.unref(); const NET = process.env.DINGTALK_ORCA_NET = `127.0.0.1:${(gate.address() as { port: number }).port}`
export const netDown = (down: boolean): void => { process.env.DINGTALK_ORCA_NET = down ? '127.0.0.1:1' : NET }
// 测试里一律不上外网
const realFetch = globalThis.fetch; globalThis.fetch = ((u: string, o?: RequestInit) => { const h = new URL(u).hostname; return h === '127.0.0.1' ? realFetch(u, o) : Promise.reject(new TypeError('fetch failed', { cause: Object.assign(new Error(`测试里不许连 ${h}`), { code: 'ENOTFOUND' }) })) }) as typeof fetch
export const BROWSER = tmp(), OPENED = path.join(BROWSER, 'opened.txt')
for (const n of ['xdg-open', 'open', 'systemctl']) { const f = path.join(BROWSER, n); writeFileSync(f, n === 'systemctl' ? `#!/bin/sh\ncat ${BROWSER}/env.txt 2>/dev/null\n` : `#!/bin/sh\n[ -e ${BROWSER}/fail ] && exit 3\necho "$DISPLAY $1" >> ${OPENED}\n`); chmodSync(f, 0o755) }
process.env.PATH = `${BROWSER}${path.delimiter}${process.env.PATH}`; process.env.DISPLAY = ':test'; delete process.env.WAYLAND_DISPLAY
type Request = (n: string, i?: unknown) => Promise<unknown>
/** 像浏览器一样打开本机网页：点面板上的「设置」，拿到网址，用口令换通行证。 */
export async function browse(request: Request, where = {}) {
  const d = await request('web.open', where) as { ok: boolean; message: string }; if (!d.ok) throw new Error(d.message)
  const url = new URL(readFileSync(OPENED, 'utf8').trim().split('\n').at(-1)!.split(' ')[1]!), q = new URLSearchParams(url.hash.slice(1)), r = await fetch(`${url.origin}/login`, { method: 'POST', body: q.get('key')! }), pass = await r.text(); if (!r.ok) throw new Error(pass)
  const get = (at: string, o: RequestInit = {}) => fetch(url.origin + at, { ...o, headers: { 'x-pass': pass, ...o.headers } })
  return { url, q, pass, get, act: async (n: string, i: unknown = {}) => { const x = await get(`/api/${n}`, { method: 'POST', body: JSON.stringify(i) }); if (!x.ok) throw new Error(`${n}：HTTP ${x.status} ${await x.text()}`); return await x.json() as { ok: boolean; message: string } } }
}
const ON_WEB = /^(connect\.(manual|spare)|connection\.save|person\.|owner\.|issues\.|options\.|wipe\.|event\.|reach\.)/
/** 只有网页能做的走网页，别的走面板。 */
export const asker = (request: () => Request) => async (n: string, i?: unknown): Promise<unknown> => (ON_WEB.test(n) ? (await browse(request())).act(n, i) : request()(n, i))
export const SECRET = 'fake-secret-for-tests-only', CLIENT = 'fake-client-id'
/** 扫码成功时假钉钉给的结果；编号都以 never-log 结尾，查日志用。 */
export const SCANNED = { client_id: CLIENT, client_secret: SECRET, user_id: 'fake-staff-one', corp_id: 'fake-corp-one', robot_name: '小甲助手' }
export const DEVICE = 'device-code-never-log', SCAN_URL = 'https://login.dingtalk.com/fake?code=never-log'
/**
 * 假钉钉。核对凭据：只认上面那个假密钥，mode 是 ok 正常、busy 限流、hang 不回应、html 乱回。
 * 收消息：gate 是取连接地址时给的 HTTP 码，200 就让连；push 推一条消息，cut 掐断，swap 要求换连接；acks 是收到的确认。
 * 回消息：发到 /hook/会话 的都记在 said 里，hook 可以改成别的回应。文件：/file 给 file 里的内容。
 * 扫码：init、begin 固定给；poll 依次给 polls 里的，剩最后一个就一直给它。字符串当状态，数字当 HTTP 错误码。
 */
export async function fakeDing() {
  const st = { mode: 'ok' as 'ok' | 'busy' | 'hang' | 'html', seen: [] as { appKey: string; appSecret: string }[], calls: [] as { step: string; body: Record<string, unknown> }[], begin: {} as object, fail: '', polls: ['WAITING'] as (string | number | object)[], base: '', close: () => {}, gate: 200, connects: 0, acks: [] as string[], said: [] as { conv: string; text: string; at: string[] }[], hook: (_n: number): { code: number; body: object } => ({ code: 200, body: { errcode: 0, processQueryKey: 'key-' + st.said.length } }), file: 'file-content', downloads: 0, uploads: [] as { type: string; name: string; body: string }[], upload: (_name: string): { code: number; body: object } => ({ code: 200, body: { errcode: 0, media_id: '@media-' + st.uploads.length } }), files: [] as { conv: string; key: string; param: Record<string, string>; robotCode: string }[], sendFile: (_j: Record<string, unknown>): { code: number; body: object } => ({ code: 200, body: { processQueryKey: 'file-key-' + st.files.length } }), /** 回不回应主动探测。 */ pongs: true, pinged: 0, live: new Set<Socket>(), frame: (_o: object) => {}, push: (_m: object) => {}, swap: () => {}, cut: () => {} }
  const srv = http.createServer((q, r) => { const got: Buffer[] = []; q.on('data', (d: Buffer) => { got.push(d) }).on('end', () => {
    const b = Buffer.concat(got).toString()
    const send = (code: number, o: unknown) => r.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o)), step = q.url!.match(/^\/app\/registration\/(\w+)$/)?.[1]
    if (q.url === '/file') { st.downloads++; r.writeHead(200, { 'content-type': 'image/png' }).end(st.file); return }
    if (q.url!.startsWith('/media/upload?')) { const name = b.match(/filename="([^"]*)"/)?.[1] ?? ''; st.uploads.push({ type: new URL(q.url!, st.base).searchParams.get('type')!, name, body: b.split('\r\n\r\n').at(-1)!.split('\r\n--')[0]! }); const a = st.upload(name); send(a.code, a.body); return }
    const j = JSON.parse(b), hook = q.url!.match(/^\/hook\/([^?]+)/)?.[1]
    if (hook) { const a = st.hook(st.said.length + 1); if (a.code === 200) st.said.push({ conv: hook, text: j.text?.content ?? j.markdown.text, at: j.at?.atUserIds ?? [] }); send(a.code, a.body); return }
    if (q.url === '/v1.0/gateway/connections/open') { if (st.gate === 200) send(200, { endpoint: st.base.replace('http', 'ws') + '/connect', ticket: 'ticket-never-log' }); else send(st.gate, { code: 'refused', message: '不让连' }); return }
    if (q.url === '/v1.0/robot/groupMessages/send' || q.url === '/v1.0/robot/oToMessages/batchSend') { const a = st.sendFile(j); if (a.code === 200) st.files.push({ conv: j.openConversationId ?? j.userIds[0], key: j.msgKey, param: JSON.parse(j.msgParam), robotCode: j.robotCode }); send(a.code, a.body); return }
    if (q.url === '/v1.0/robot/messageFiles/download') { send(200, { downloadUrl: st.base + '/file' }); return }
    if (step) {
      st.calls.push({ step, body: j })
      if (st.fail === step) { r.destroy(); return }
      if (step === 'init') { send(200, { errcode: 0, nonce: 'nonce-never-log', expires_in: 300 }); return }
      if (step === 'begin') { send(200, { errcode: 0, device_code: DEVICE, verification_uri_complete: SCAN_URL, expires_in: 600, interval: 0.03, ...st.begin }); return }
      const p = st.polls.length > 1 ? st.polls.shift()! : st.polls[0]!
      if (typeof p === 'number') send(p, {}); else send(200, { errcode: 0, ...(typeof p === 'string' ? { status: p, ...(p === 'SUCCESS' && SCANNED) } : p) }); return
    }
    st.seen.push(j)
    if (st.mode === 'hang') return
    if (st.mode === 'html') { r.writeHead(502).end('<html>'); return }
    if (st.mode === 'busy') { send(429, { code: 'Throttling', message: '太快了' }); return }
    if (j.appSecret === SECRET) send(200, { accessToken: 'fake-token-never-log', expireIn: 7200 }); else send(400, { code: 'invalidClientSecret', message: `无效的密钥 ${j.appSecret}` })
  }) })
  srv.on('upgrade', (q, s: Socket) => {
    s.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-' + 'C5AB0DC85B11').digest('base64')}\r\n\r\n`)
    st.live.add(s); st.connects++; s.on('close', () => st.live.delete(s)).on('error', () => st.live.delete(s))
    let got = Buffer.alloc(0)
    s.on('data', (d) => { // 客户端发来的都带掩码；测试里的都很短
      got = Buffer.concat([got, d])
      while (got.length >= 6) { const small = got[1]! & 127, n = small === 126 ? got.readUInt16BE(2) : small, at = small === 126 ? 4 : 2; if (got.length < at + 4 + n) return; const mask = got.subarray(at, at + 4), body = got.subarray(at + 4, at + 4 + n).map((x, i) => x ^ mask[i % 4]!); if ((got[0]! & 15) === 1) st.acks.push(JSON.parse(Buffer.from(body).toString()).headers.messageId); else if ((got[0]! & 15) === 9) { st.pinged++; if (st.pongs) s.write(Buffer.from([0x8a, 0])) } else if ((got[0]! & 15) === 8) s.end(); got = got.subarray(at + 4 + n) }
    })
  })
  let count = 0; st.frame = (o) => { const p = Buffer.from(JSON.stringify(o)); for (const s of st.live) s.write(Buffer.concat([p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 255]), p])) }
  st.push = (m) => st.frame({ type: 'CALLBACK', headers: { topic: '/v1.0/im/bot/messages/get', messageId: `f${++count}` }, data: JSON.stringify(m) }); st.swap = () => st.frame({ type: 'SYSTEM', headers: { topic: 'disconnect', messageId: 'x' }, data: '{}' }); st.cut = () => { for (const s of st.live) s.destroy() }
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
  st.base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`; st.close = () => { st.cut(); srv.closeAllConnections(); srv.close() }
  return st
}
/**
 * 假的 Orca 命令：列出给定的 bot、开关终端、收信、取回答。把收到的参数和环境变量名记到 calls.txt，交来的信记到 sent.txt。
 * bots.json 在的话，bot 列表照它给。目录里放一个 fail-命令.json，那条命令就照它报错；closed.txt 里写着的聊天算已经关了；term-编号 这个文件在，终端就在。
 */
export function fakeOrca(dir: string, answer: unknown): string {
  const f = path.join(dir, 'orca-ide')
  writeFileSync(f, `#!/usr/bin/env node
const fs=require('fs'),D=${JSON.stringify(dir)}+'/',a=process.argv.slice(2),arg=(n)=>a[a.indexOf(n)+1],has=(x)=>fs.existsSync(D+x),read=(x)=>has(x)?fs.readFileSync(D+x,'utf8'):'';
fs.appendFileSync(D+'calls.txt',JSON.stringify([a,process.env])+'\\n');
const out=(o)=>{console.log(JSON.stringify(o));process.exit(o.ok===false?1:0)},ok=(result)=>out({ok:true,result}),no=(code,message)=>out({ok:false,error:{code,message}});
if(has('fail-'+a[1]+'.json'))out(JSON.parse(read('fail-'+a[1]+'.json')));
const t=arg('--terminal'),there=has('term-'+t);
if(a[0]==='bot')out(has('bots.json')?JSON.parse(read('bots.json')):${JSON.stringify(answer)});
if(a[0]==='worktree')ok({worktree:{path:D+'bot'}});
if(a[0]==='plugin'&&a[1]==='list')ok({plugins:[{pluginKey:'someone.dingtalk',status:'running'}]});
if(a[0]==='plugin')ok({});
if(a[1]==='create'){const h='t'+process.pid;fs.writeFileSync(D+'term-'+h,arg('--title'));ok({terminal:{handle:h}})}
if(a[1]==='show')there?ok({terminal:{title:read('term-'+t),connected:true}}):no('terminal_handle_stale','没有这个终端');
if(a[1]==='close'){fs.rmSync(D+'term-'+t);ok({})}
if(a[1]==='inbox')ok({messages:read('answers.txt').split('\\n').filter(Boolean).map((x)=>JSON.parse(x)).reverse()});
if(a[1]==='send'){let c=arg('--chat');if(read('closed.txt').includes(c))no('bot_chat_not_found','聊天没了');const id='msg_'+process.pid;if(c==='new')c='chat-'+process.pid;
fs.appendFileSync(D+'sent.txt',JSON.stringify({id,chat:c,asked:arg('--chat'),from:arg('--from'),to:arg('--to'),subject:arg('--subject'),body:fs.readFileSync(0,'utf8')})+'\\n');if(fs.existsSync(D+'slow'))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600);ok({message:{id,to_handle:'orca_session_id:'+c}})}
no('unknown',a.join(' '))
`, { mode: 0o755 }); return f
}
export type Sent = { id: string; chat: string; asked: string; from: string; to: string; subject: string; body: string }
export const sentTo = (dir: string): Sent[] => { const f = path.join(dir, 'sent.txt'); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Sent) : [] }
let answers = 0
/** 假 bot 回答一句。 */
export const answer = (dir: string, s: Sent, body: string): void => { appendFileSync(path.join(dir, 'answers.txt'), JSON.stringify({ id: `a${++answers}`, type: 'status', thread_id: s.id, from_handle: `orca_session_id:${s.chat}`, body, payload: JSON.stringify({ requestId: s.id, botAnswer: true }) }) + '\n') }
let messages = 0
/** 钉钉推来的一条消息。 */
export const ding = (base: string, text: string, o: Record<string, unknown> = {}): Record<string, unknown> => { const conversationId = String(o.conversationId ?? 'c1'); return { msgId: `m${++messages}`, conversationId, conversationType: '1', senderStaffId: 'staff-000111', senderId: 'raw-1', senderNick: '甲', msgtype: 'text', text: { content: text }, createAt: Date.now(), sessionWebhook: `${base}/hook/${conversationId}?session=hook-never-log`, sessionWebhookExpiredTime: Date.now() + 5400000, robotCode: 'r', ...o } }
export const BOTS = { ok: true, result: { bots: [{ id: 'b1', name: '小甲', paused: false }, { id: 'b2', name: '小乙', paused: true }] } }
