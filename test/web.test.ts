// 本机网页的门：只有从面板打开的那个标签页能用。还有最近问题、新 bot 自动出现、打开浏览器。
import { assert, test as plain } from 'orca/testing'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createIssues, type Trouble } from '../src/issues'
import { createLog } from '../src/log'
import { createWeb } from '../src/web'
import type { State } from '../src/protocol'
import { B, box, test, until } from './box'
import { BOTS, browse, BROWSER, CLIENT, OPENED, SECRET, seen, tmp } from './help'
/** 能随便写 Host 的请求；fetch 不让改。 */
const knock = (port: string, at: string, headers: Record<string, string>, method = 'GET') => new Promise<number>((ok, no) => { http.request({ host: '127.0.0.1', port, path: at, method, headers }, (r) => { r.resume(); ok(r.statusCode!) }).on('error', no).end() })
const req = (b: { ask: (n: string, i?: unknown) => Promise<unknown> }) => (n: string, i?: unknown) => b.ask(n, i)

test('网页：口令只能用一次；没有通行证、别的网站、别的域名都进不来；口令和通行证不进日志', async () => {
  const b = await box(), w = await browse(req(b), { tab: 'events', bot: 'x1' }), { origin, port, hostname } = w.url; assert.equal(hostname, '127.0.0.1'); assert.deepEqual([w.q.get('tab'), w.q.get('bot'), w.url.search], ['events', 'x1', ''])
  assert.equal((await fetch(`${origin}/login`, { method: 'POST', body: w.q.get('key')! })).status, 401); assert.equal((await fetch(`${origin}/login`, { method: 'POST', body: '乱猜' })).status, 401)
  for (const at of ['/api/state', '/api/wipe.all']) for (const h of [{}, { 'x-pass': 'x' }]) assert.equal((await fetch(origin + at, { method: at.endsWith('all') ? 'POST' : 'GET', headers: h as Record<string, string> })).status, 401)
  const ok = { host: `127.0.0.1:${port}`, 'x-pass': w.pass }; assert.equal(await knock(port, '/api/state', ok), 200); assert.equal(await knock(port, '/api/state', { ...ok, host: `evil.example:${port}` }), 403); assert.equal(await knock(port, '/', { host: `localhost:${port}` }), 403); assert.equal(await knock(port, '/api/wipe.all', { ...ok, origin: 'https://evil.example' }, 'POST'), 403); assert.ok(b.config().bindings.length)
  for (const at of ['/../worker.ts', '/panel.js', '/%2e%2e/worker.ts', '/api/没有']) assert.equal(await knock(port, encodeURI(at), ok), 404, at); assert.equal((await w.get('/api/connect.scan', { method: 'POST', body: '{}' })).status, 404, '面板的操作网页用不了')
  const bad = await w.get('/api/connect.manual', { method: 'POST', body: `{"clientSecret":"${SECRET}"` }); assert.equal(bad.status, 400); assert.ok(!(await bad.text()).includes(SECRET)); assert.equal(await w.get('/api/options.save', { method: 'POST', body: 'x'.repeat(70000) }).then((r) => r.status, () => 400), 400)
  const v = JSON.parse(readFileSync(path.join(import.meta.dirname, '../orca-plugin.json'), 'utf8')).version as string; assert.deepEqual([(await fetch(origin + '/')).headers.get('x-version'), (await fetch(`${origin}/api/state`)).headers.get('x-version')], [v, v], '链接过期的那一屏也要写是哪一版');
  for (const x of [w.q.get('key')!, w.pass, SECRET]) assert.ok(!b.logs().includes(x)); assert.match(b.logs(), /本机网页拒绝了一次访问：POST \/login/); await b.stop(); await assert.rejects(fetch(origin)); await b.start(); await b.close()
})
test('网页：文件都拿得到、规矩写在头里；情况没变就不重复给；密钥和人员 ID 不给', async () => {
  const b = await box(), w = await browse(req(b)); for (const at of ['/', '/theme.css', '/web.css', '/web.js', '/web-view.js', '/common.js', '/i18n/text.js', '/i18n/zh.js', '/i18n/en.js']) { const r = await fetch(w.url.origin + at), t = await r.text(); assert.equal(r.status, 200); assert.ok(t.length > 300); assert.match(r.headers.get('content-security-policy')!, /default-src 'none'/); assert.ok(!t.includes(CLIENT)) }
  const s = seen(await (await w.get('/api/state')).json()) as { v: number; state: State; fields: { key: string; label: string }[] }; assert.equal(s.state.rows.length, 2); assert.ok(s.fields.some((f) => f.key === 'holdSeconds')); const said = (k: string): string => s.fields.find((f) => f.key === k)!.label; for (const x of ['私聊', '@我的', '审批', '会议']) assert.ok(said('urgentSeconds').includes(x) && !said('slowMinutes').includes(x), x); for (const x of ['日历', '待办', '邮件', '没 @ 的群消息']) assert.ok(said('slowMinutes').includes(x) && !said('urgentSeconds').includes(x), x); assert.ok(!JSON.stringify(s).includes(SECRET) && !JSON.stringify(s).includes('staff-000111')); await until('没变', async () => { const x = await (await w.get('/api/state')).json() as { v: number }; return (await w.get(`/api/state?v=${x.v}`)).status === 204 }); await b.close()
})
plain('网页：口令一分钟后作废', async () => {
  const w = createWeb({ dir: tmp(), log: createLog(() => {}), state: () => ({ v: 1, body: {} }), act: () => undefined }), u = new URL(await w.link({})), real = Date.now; try { Date.now = () => real() + 61000; assert.equal((await fetch(`${u.origin}/login`, { method: 'POST', body: new URLSearchParams(u.hash.slice(1)).get('key')! })).status, 401) } finally { Date.now = real; await w.stop() }
})
test('打开浏览器：Orca 没告诉插件屏幕在哪，就问系统；还不行就把网址交给面板', async () => {
  const b = await box(), env = path.join(BROWSER, 'env.txt'), fail = path.join(BROWSER, 'fail'), had = process.env.DISPLAY; delete process.env.DISPLAY
  try {
    writeFileSync(env, 'SECRET_THING=env-never-log\nDISPLAY=:7\nXAUTHORITY=/x\n'); assert.ok((await b.ask('web.open', {})).ok); assert.match(readFileSync(OPENED, 'utf8').trim().split('\n').at(-1)!, /^:7 http:\/\/127\.0\.0\.1:/); assert.ok(!b.logs().includes('env-never-log'))
    writeFileSync(fail, ''); const d = await b.ask('web.open', { tab: 'issues' }) as { ok: boolean; url?: string }; assert.ok(!d.ok && d.url!.includes('tab=issues')); rmSync(env); assert.ok((await b.ask('web.open', {}) as { url?: string }).url); assert.match(b.logs(), /问不到屏幕在哪/); assert.match(b.logs(), /打开浏览器失败：本机网页，xdg-open，\d+ms，退出码 3/)
  } finally { process.env.DISPLAY = had; rmSync(fail, { force: true }); rmSync(env, { force: true }) } await b.close()
})
for (const [where, DIR] of [['Orca 自己的数据位置', () => path.join(process.env.ORCA_USER_DATA_PATH!, 'bots')], ['~/.orca', () => path.join(process.env.HOME!, '.orca', 'bots')]] as const) test(`新建、改名、暂停、删掉 bot：自己就变，不用点检查（bot 放在 ${where}）`, async () => {
  const other = path.join(process.env.ORCA_USER_DATA_PATH!, 'bots'); rmSync(other, { recursive: true, force: true }); const dir = DIR(); mkdirSync(dir, { recursive: true }); const b = await box(), bots = BOTS.result.bots, now = async (list: object[], what: string, ok: (s: State) => boolean) => { writeFileSync(path.join(b.dir, 'bots.json'), JSON.stringify({ ok: true, result: { bots: list } })); writeFileSync(path.join(dir, `f${Date.now()}`), ''); const t = Date.now(); await until(what, async () => ok(await b.state()), 4000); return Date.now() - t }
  const took = await now([...bots, { id: 'b3', name: '小丙', paused: false }], '新的', (s) => s.rows.some((r) => r.botId === 'b3' && r.foundAt > 0)); assert.ok(took < 3000, `${took}ms`); assert.ok((await b.state()).rows.filter((r) => r.botId !== 'b3').every((r) => r.foundAt === 0)); assert.equal(b.d.connects, 1, '没连的 bot 变了，不影响正在收发的')
  await now([{ ...bots[0]!, name: '小甲甲' }, bots[1]!], '改名', (s) => s.rows[0]!.botName === '小甲甲' && s.rows.length === 2); await now([{ ...bots[0]!, paused: true }], '暂停', (s) => s.rows[0]!.paused); await now([], '删掉', (s) => !!s.rows[0]?.gone && s.issues.some((i) => i.badge === 'bot 没了' && !i.endAt)); await b.close()
})
test('切走再切回来：停在原来那一屏；机器人 ID 给完整的；重试会马上重连；问题恢复了会记下', async () => {
  const b = await box(); await b.ask('view.set', { at: 'connect', botId: 'b2' }); assert.deepEqual((await b.state()).view, { at: 'connect', botId: 'b2' }); assert.equal((await b.state()).rows[0]!.connection!.robotId, CLIENT); b.push('一是什么？', { robotCode: 'code-from-ding' }); await until('钉钉给的编号', async () => (await b.state()).rows[0]!.connection!.robotId === 'code-from-ding')
  b.d.gate = 403; b.d.cut(); await until('记下问题', async () => (await b.state()).issues.some((i) => i.badge === '收不到消息' && !i.endAt)); b.d.gate = 200; assert.ok((await b.ask('check.run')).ok); await b.up(); await until('恢复', async () => { const { issues } = await b.state(); return issues.length && issues.every((i) => i.endAt) })
  assert.ok(existsSync(path.join(b.root, 'issues.json'))); await b.stop(); await b.start(); await b.up(); assert.ok((await until('重启后还在', async () => { const s = await b.state(); return !s.checking && s.issues })).length); assert.ok((await b.ask('issues.clear')).ok); assert.deepEqual((await b.state()).issues, []); await b.close()
})
test('网页上改设置只改那一项，不用断开；写错的、老版本那几项都不收', async () => {
  const b = await box({ bindings: [B('x1', CLIENT, 'b1', { access: { files: 'list', later: 1 } })] }), w = await browse(req(b)); assert.ok((await w.act('connection.save', { id: 'x1', files: 'owner' })).ok); assert.deepEqual(b.config().bindings[0].access, { files: 'owner', later: 1 }); for (const bad of [{ files: 'all' }, { who: 'owner' }, {}]) assert.ok(!(await w.act('connection.save', { id: 'x1', ...bad })).ok); assert.deepEqual(b.config().bindings[0].access, { files: 'owner', later: 1 }); assert.equal(b.d.connects, 1, '改设置不用断开'); await b.close()
})
plain('最近的问题：十分钟里又犯的接着算同一条，过了才算新的；最多留五十条，还没好的不丢', () => {
  let t = 1e6; const q = createIssues(createLog(() => {}), () => t), x = (key: string): Trouble => ({ key, source: 's', level: 'danger', badge: 'b', msg: 'm', act: '', botId: '', id: '' }); q.sync([x('a')]); t += 1000; q.sync([]); assert.ok(q.all()[0]!.endAt); t += 60000; q.sync([x('a')]); assert.deepEqual(q.all().map((i) => [i.at, i.endAt]), [[1e6, 0]]); q.sync([]); t += 700000; q.sync([x('a')]); assert.equal(q.all().length, 2)
  for (let i = 0; i < 80; i++) { t += 1000; q.sync([x('a'), x(`n${i}`)]) } assert.equal(q.all().length, 50); assert.ok(q.all().some((i) => i.key === 'a' && !i.endAt)); q.clear(); assert.equal(q.all().length, 2)
})
