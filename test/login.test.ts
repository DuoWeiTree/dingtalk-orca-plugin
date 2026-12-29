// 钉钉登录：本来就登录着的不动它；扫码、换账号、退出、没开通、没网；没有登录工具就下载；手动连接的机器人认主人。
import { assert } from 'orca/testing'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Login, State } from '../src/protocol'
import { readFailure, readLink, readPage, readPlace, readWebFailure } from '../src/login'
import { B, box, quiet, test, until } from './box'
import { BACK, CODE, fakeDws, fakeMirror, ME, OTHER, PAGE, type Plan } from './dws'
import { BROWSER, CLIENT, OPENED, answer } from './help'
const HOME = process.env.HOME!, PLACE = path.join(HOME, '.local/bin/dws')
async function pc(plan: Plan = {}, options: object = {}, bindings: object[] = []) {
  const d = fakeDws(plan), b = await box({ bindings, options: { dwsCli: d.cli, ...options } })
  const is = (what: string, ok: (l: Login, s: State) => unknown) => until<State | false>(what, async () => { const s = await b.state(); return ok(s.login, s) ? s : false })
  return { ...b, dws: d, is, at: (x: string) => is(`登录 ${x}`, (l) => l.step?.status === x), open: () => b.ask('panel.here') }
}
const clean = (b: { logs(): string }): void => { for (const w of [CODE, ME.corp_id, ME.user_id, OTHER.user_id]) assert.ok(!b.logs().includes(w), `日志里有 ${w}`) }

test('本来就登录着：直接显示是谁，不出码，不下载，除了查一下什么都不碰', async () => {
  const b = await pc({ in: [ME] }), s = await b.is('认出来', (l) => l.who); await b.open(); await b.open(); await quiet(300)
  assert.deepEqual([s.login.who, s.view.at, (await b.state()).login.step], [{ name: '小测', org: '假公司' }, 'list', null]); assert.deepEqual([...new Set(b.dws.calls())], ['auth status --readonly -f json | direct,zh']); assert.ok(!existsSync(path.join(HOME, '.dws'))); clean(b)
})
test('没登录：停在登录那一屏，有人看才出码；扫了显示是谁，技能装一次；倒计时按 dws 真会等的 10 分钟', async () => {
  const b = await pc(); await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await quiet(200); assert.deepEqual(b.dws.did('auth login'), []); await b.open(); const s = await b.at('WAITING'); assert.ok(s.login.step!.qr); const left = s.login.step!.expiresAt - Date.now(); assert.ok(left > 590000 && left <= 600000, String(left))
  await b.open(); assert.equal(b.dws.did('auth login').length, 1); b.dws.set({ next: 'lost' }); await b.is('说问不到', (l) => /会一直重试/.test(l.step?.message ?? '')); b.dws.set({ next: 'wait' }); await b.is('又通了', (l) => l.step?.message === ''); b.dws.set({ next: 'ok' }); const t = await b.at('SUCCESS')
  assert.deepEqual(t.login.who, { name: '小测', org: '假公司' }); assert.equal(b.dws.did('skill setup --yes').length, 1); await b.ask('login.close'); const e = await b.state(); assert.deepEqual([e.view.at, e.login.step], ['list', null]); clean(b)
})
test('能换一个码；能返回，返回后不再自己跳回来；钉钉技能本来就有的不装', async () => {
  const b = await pc(); await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await b.open(); const n = (await b.at('WAITING')).login.step!.n; await b.ask('login.start'); await b.is('新的码', (l) => l.step?.status === 'WAITING' && l.step.n > n); await b.ask('login.close'); await b.open(); await quiet(200)
  assert.equal((await b.state()).view.at, 'list'); assert.equal(b.dws.did('auth login').length, 2); const own = path.join(HOME, '.claude/skills/dingtalk-mine'); mkdirSync(own, { recursive: true }); b.dws.set({ next: 'ok' }); await b.ask('login.start'); await b.at('SUCCESS'); assert.match(b.logs(), /登录取消了：换一个码，等了 \d+ 秒，停在 WAITING[\s\S]*登录取消了：点了返回/); assert.deepEqual(b.dws.did('skill'), []); rmSync(own, { recursive: true })
})
test('没登成：没开通（有没有管理员名字）、码过期、没网、手机上不同意，各说各的', async () => {
  const no = '您暂无 CLI 数据访问权限，请联系管理员开启', b = await pc({ next: no, banner: '⚠️  您暂无 CLI 数据访问权限\n\n   组织主管理员：张三、李四\n   请联系组织主管理员开启后重新登录。\n' }); await b.ask('login.start'); const d = (await b.at('DENIED')).login.step!; assert.deepEqual([d.admin, d.message], ['张三、李四', no]); assert.match(b.logs(), /扫码以后的原话：.*您暂无 CLI 数据访问权限.*组织主管理员：（名字写在面板上）/); assert.match(b.logs(), /dws 没说授权到了哪家公司/); assert.ok(!b.logs().includes('张三'))
  for (const [next, x] of [[no, 'DENIED'], ['该组织尚未开启CLI数据访问权限', 'LIMITED'], ['设备授权码已过期（900 秒），请重试', 'EXPIRED'], ['down', 'OFFLINE'], ['用户拒绝了授权请求', 'ERROR'], ['换取 token 失败: MCP token exchange failed: X - 某个原因', 'ERROR']] as const) { b.dws.set({ next, banner: '' }); await b.ask('login.close'); await b.ask('login.start'); const l = (await b.at(x)).login.step!; assert.equal(l.admin, ''); assert.equal(!!l.qr, x === 'EXPIRED'); if (x === 'ERROR') assert.match(l.message, /没有同意|某个原因/) }
  assert.match(b.logs(), /归为 OFFLINE，它说：.*no such host/); assert.deepEqual(b.dws.did('skill'), []); assert.equal(readLink('没有地址'), null); assert.equal(readFailure('x', '').status, 'ERROR')
})
test('在浏览器里登录：打开网址，公司没开通就等申请，申请了等批准，批了自动登录；一直不出二维码', async () => {
  const b = await pc({ next: 'wait' }); await b.ask('login.start', { web: true }); const u = (await b.is('网址有了', (l) => l.step && ['BROWSER', 'UNOPENED'].includes(l.step.status))).login.step!; assert.deepEqual([u.web, u.qr], [true, null])
  b.dws.set({ next: 'apply' }); await b.at('APPLY'); await b.ask('login.open'); assert.deepEqual(readFileSync(OPENED, 'utf8').trim().split('\n').slice(-2).map((l) => l.split(' ')[1]), [PAGE, BACK]); b.dws.set({ next: 'approving' }); await b.at('APPROVING'); b.dws.set({ next: 'apply' }); await b.at('APPLY'); b.dws.set({ next: 'approving' }); await b.at('APPROVING'); b.dws.set({ next: 'ok' }); const s = await b.at('SUCCESS')
  assert.equal(s.login.who!.org, '假公司'); assert.deepEqual(b.dws.did('auth login'), ['auth login --no-browser | direct,zh']); assert.match(b.logs(), /浏览器登录：已经申请，等管理员批准[\s\S]*登录成功：.*授权到的公司：假公司/); clean(b)
})
test('浏览器登录没成：没给这个人、没批、没人登录、点了取消、没网，各说各的；能改回二维码', async () => {
  const b = await pc({ next: 'wait' }); const go = async (first: string, next: string, x: string) => { b.dws.set({ next: first }); await b.ask('login.start', { web: true }); await b.is('等着', (l) => l.step && (first === 'wait' ? ['BROWSER', 'UNOPENED'] : [first.toUpperCase()]).includes(l.step.status)); b.dws.set({ next }); return (await b.at(x)).login.step! }
  assert.equal((await go('wait', '该组织尚未开启CLI数据访问权限', 'LIMITED')).message, '该组织尚未开启CLI数据访问权限'); assert.equal((await go('approving', 'context deadline exceeded', 'UNAPPROVED')).web, true); assert.match(b.logs(), /归为 UNAPPROVED，它说：dingtalk login failed: context deadline exceeded。扫码以后的原话：⏳ 等待管理员审批中\n/)
  assert.equal((await go('apply', 'context deadline exceeded', 'ERROR')).message, '操作超时，请重新登录'); assert.equal((await go('wait', '授权超时（5分钟），请重试', 'ERROR')).message, '授权超时（5分钟），请重试'); assert.equal((await go('wait', '回调中未收到授权码', 'ERROR')).message, '浏览器里没有同意登录')
  b.dws.set({ next: 'down' }); await b.ask('login.start', { web: true }); assert.equal((await b.at('OFFLINE')).login.step!.web, true); b.dws.set({ next: 'approving' }); await b.ask('login.start', { web: true }); await b.at('APPROVING'); b.dws.set({ next: 'wait' }); await b.ask('login.start', {}); const s = await b.at('WAITING'); assert.deepEqual([s.login.step!.web, s.login.step!.link], [false, '']); assert.match(b.logs(), /登录取消了：改用二维码，等了 .*停在 APPROVING/); clean(b)
})
test('浏览器打不开：给网址让人复制；人自己打开登录了，照样成', async () => {
  const b = await pc({ next: 'wait' }), fail = path.join(BROWSER, 'fail'); writeFileSync(fail, ''); try { await b.ask('login.start', { web: true }); assert.equal((await b.at('UNOPENED')).login.step!.link, PAGE); b.dws.set({ next: 'ok' }); assert.equal((await b.at('SUCCESS')).login.step!.link, '') } finally { rmSync(fail, { force: true }) }
})
test('浏览器登录的输出怎么认：最后说的算；网址和跳回来的地址', async () => {
  assert.deepEqual(readPage(`x\n  ${PAGE}\n`), { url: PAGE, back: BACK }); assert.equal(readPage('没有'), null); const a = '\n⏳ 该组织尚未开启CLI数据访问权限，请在浏览器中提交授权申请...\n'
  assert.deepEqual([readPlace('等'), readPlace(a), readPlace(a + '\r⏳ 等待管理员审批中 (5s/600s)'), readPlace(a + '\r⏳ 等待管理员审批中 (5s/600s)   \r⏳ 等待提交申请中 (10s/600s)')], ['BROWSER', 'APPLY', 'APPROVING', 'APPLY']); assert.equal(readWebFailure('dingtalk login failed: context deadline exceeded', '还没有网址').status, 'OFFLINE')
})
test('换账号：新的成了才退旧的，而且只退那一个；中途放弃、扫的还是同一个人，都不退', async () => {
  const b = await pc({ in: [ME], login: OTHER }); await b.is('认出来', (l) => l.who); await b.ask('login.start'); await b.at('WAITING'); assert.equal((await b.state()).login.who!.name, '小测'); await b.ask('login.close'); await quiet(150); assert.deepEqual([b.dws.inside(), b.dws.did('auth logout')], [['小测'], []])
  b.dws.set({ next: 'ok', login: ME }); await b.ask('login.start'); await b.at('SUCCESS'); assert.deepEqual(b.dws.did('auth logout'), []); await b.ask('login.close'); b.dws.set({ login: OTHER }); await b.ask('login.start'); const s = await b.at('SUCCESS')
  assert.equal(s.login.who!.name, '小乙'); assert.deepEqual([b.dws.inside(), b.dws.did('auth logout')], [['小乙'], [`auth logout --profile ${ME.corp_id}:${ME.user_id} | direct,zh`]]); clean(b)
})
test('退出：指明是谁，退完回到登录那一屏；没登录时说没登录', async () => {
  const b = await pc({ in: [OTHER, ME] }); await b.is('认出来', (l) => l.who); assert.deepEqual(await b.ask('login.out'), { ok: true, message: '已退出当前钉钉账号' }); assert.deepEqual(b.dws.inside(), ['小乙']); assert.equal((await b.state()).login.who!.name, '小乙')
  await b.ask('login.out'); const s = await b.state(); assert.deepEqual([s.login.who, s.view.at], [null, 'login']); assert.equal((await b.ask('login.out')).ok, false); assert.ok(b.dws.did('auth logout').every((l) => l.includes('--profile')))
})
test('登录状态读不出来，不当成没登录，也不去出码', async () => {
  const b = await pc({ status: { success: true, authenticated: false, reason: 'keychain_unavailable' } }); await b.is('查过了', (l) => l.checked); await b.open(); await quiet(200); assert.equal((await b.state()).view.at, 'list'); assert.deepEqual(b.dws.did('auth login'), []); assert.match(b.logs(), /查不清钉钉登录着没有：keychain_unavailable/)
})
test('没有登录工具：下载、核对、放到默认位置，再出码；校验不对的不用；没网说没网；那里有别的东西不盖掉', async () => {
  const d = fakeDws(), m = await fakeMirror(d.code), b = await pc({}, { dwsCli: '', npmBase: m.base })
  try {
    m.spoil = true; await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await b.open(); assert.match((await b.at('ERROR')).login.step!.message, /校验不对/); assert.ok(!existsSync(PLACE)); mkdirSync(path.dirname(PLACE), { recursive: true }); writeFileSync(PLACE, '别人的'); await b.ask('login.start'); assert.match((await b.at('ERROR')).login.step!.message, /已经有一份/); assert.equal(readFileSync(PLACE, 'utf8'), '别人的'); rmSync(PLACE)
    m.spoil = false; d.set({ noVersion: true }); await b.ask('login.start'); await b.is('运行不了', (l) => /运行不了/.test(l.step?.message ?? '')); assert.ok(!existsSync(PLACE)); d.set({ noVersion: false }); await b.ask('login.start'); await b.at('WAITING'); assert.equal(statSync(PLACE).mode & 0o777, 0o755); assert.deepEqual(readdirSync(path.dirname(PLACE)), ['dws']); assert.match(b.logs(), /下载登录工具成功：127\.0\.0\.1:\d+\/p\.tgz，HTTP 200/)
    const hits = m.hits.length; await b.ask('login.start'); await quiet(200); await b.at('WAITING'); assert.equal(m.hits.length, hits)
  } finally { m.close(); rmSync(PLACE, { force: true }) }
  await b.close(); const off = await pc({}, { dwsCli: '', npmBase: m.base }); await off.ask('login.start'); await off.at('OFFLINE'); assert.match(off.logs(), /查登录工具的版本第 2 次失败：.*ECONNREFUSED/)
})
const BARE = B('x1', CLIENT, 'b1', { owner: null }), SAY = { senderCorpId: ME.corp_id, senderNick: '小测' }
test('手动连接的机器人：第一条私聊的公司和人都和登录一样，就是主人，那句话照样答；后面的不再问', async () => {
  const b = await pc({ in: [ME] }, {}, [BARE]); await b.is('认出来', (l) => l.who); b.push('帮我看看。', SAY); b.push('还有这个。', SAY); const s = await b.letter(); assert.match(s.body, /帮我看看。[\s\S]*还有这个。/); answer(b.dir, s, '好的'); assert.match(await b.said().then((x) => x.text), /好的/)
  const o = await until('记下主人', () => b.config().bindings[0].owner); assert.deepEqual([o.staffId, o.name], [ME.user_id, '小测']); assert.match(b.logs(), /公司和人都和这台电脑的钉钉登录一样/); clean(b)
})
test('有一样对不上就不认：公司不同、人不同、没给公司、在群里、没登录、刚刚退出了；口令照旧能用', async () => {
  const b = await pc({ in: [ME] }, {}, [BARE]); await b.is('认出来', (l) => l.who); let n = 0; const tries = [{ ...SAY, senderCorpId: 'corp-else' }, { ...SAY, senderStaffId: 'staff-000999' }, { senderNick: '小测' }, { ...SAY, conversationType: '2', isInAtList: true }]
  for (const x of tries) { b.push('你好', { ...x, conversationId: `c${++n}` }); await b.said(n) } assert.equal(b.config().bindings[0].owner, null)
  b.dws.set({ in: [] }); b.push('你好', { ...SAY, conversationId: 'c9' }); await b.said(++n); assert.equal(b.config().bindings[0].owner, null); assert.deepEqual(b.sent(), [])
  await b.ask('owner.code', { id: 'x1' }); b.push((await b.live())!.code!.code, SAY); await until('口令认主人', () => b.config().bindings[0].owner?.staffId === ME.user_id)
})
