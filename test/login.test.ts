// 钉钉登录：本来就登录着的不动它；扫码、换账号、退出、没开通、没网；没有 dws 先问再下载；旧版放的 dws；手动连接的机器人认主人。
import { createHash } from 'node:crypto'
import { assert } from 'orca/testing'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Login as RawLogin, Shown, State as RawState } from '../src/protocol'
import { colleague } from '../src/orca/mail'
import { oldDws, removeDws } from '../src/dws'
import { readFailure, readList, readLink, readPage, readPlace, readWebFailure } from '../src/login'
import { B, box, quiet, test, until } from './box'
import { BACK, CODE, fakeDws, fakeMirror, idOf, ME, OTHER, PAGE, THREE, TWO, type Plan } from './dws'
import { BROWSER, CLIENT, OPENED, answer, seen, tmp } from './help'
/** 照中文写成字以后的样子，和界面收到的一样。 */
type Login = Shown<RawLogin>; type State = Shown<RawState>
const HOME = process.env.HOME!, PLACE = path.join(HOME, '.local/bin/dws')
async function pc(plan: Plan = {}, options: object = {}, bindings: object[] = [], before?: (root: string) => void) {
  const d = fakeDws(plan), raw = await box({ bindings, options: { dwsCli: d.cli, ...options }, before }), b = { ...raw, state: async (): Promise<State> => seen(await raw.state()), ask: async (n: string, i?: unknown) => seen(await raw.ask(n, i)) }
  const is = (what: string, ok: (l: Login, s: State) => unknown) => until<State | false>(what, async () => { const s = await b.state(); return ok(s.login, s) ? s : false })
  return { ...b, dws: d, is, at: (x: string) => is(`登录 ${x}`, (l) => l.step?.status === x), open: () => b.ask('panel.here') }
}
const BARE = B('x1', CLIENT, 'b1', { owner: null }), SAY = { senderCorpId: ME.corp_id, senderNick: '小测' }
const clean = (b: { logs(): string }): void => { for (const w of [CODE, ME.corp_id, ME.user_id, OTHER.user_id]) assert.ok(!b.logs().includes(w), `日志里有 ${w}`) }

test('本来就登录着：直接显示是谁，不出码，不下载，除了查一下什么都不碰', async () => {
  const b = await pc({ in: [ME] }), s = await b.is('认出来', (l) => l.who); await b.open(); await b.open(); await quiet(300)
  assert.deepEqual([s.login.who, s.view.at, (await b.state()).login.step], [{ name: '小测', org: '假公司' }, 'list', null]); assert.deepEqual([...new Set(b.dws.calls())], ['profile list -f json | direct,zh']); assert.ok(!existsSync(path.join(HOME, '.dws'))); clean(b)
})
test('没登录：停在登录那一屏，有人看才出码；扫了显示是谁，不自己装技能；倒计时按 dws 真会等的 10 分钟', async () => {
  const b = await pc(); await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await quiet(200); assert.deepEqual(b.dws.did('auth login'), []); await b.open(); const s = await b.at('WAITING'); assert.ok(s.login.step!.qr); const left = s.login.step!.expiresAt - Date.now(); assert.ok(left > 590000 && left <= 600000, String(left))
  await b.open(); assert.equal(b.dws.did('auth login').length, 1); b.dws.set({ next: 'lost' }); await b.is('说问不到', (l) => /会一直重试/.test(l.step?.message ?? '')); b.dws.set({ next: 'wait' }); await b.is('又通了', (l) => l.step?.message === ''); b.dws.set({ next: 'ok' }); const t = await b.at('SUCCESS')
  assert.deepEqual(t.login.who, { name: '小测', org: '假公司' }); assert.deepEqual(b.dws.did('skill'), []); await b.ask('login.close'); const e = await b.state(); assert.deepEqual([e.view.at, e.login.step], ['list', null]); clean(b)
})
test('能换一个码；能返回，返回后不再自己跳回来', async () => {
  const b = await pc(); await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await b.open(); const n = (await b.at('WAITING')).login.step!.n; await b.ask('login.start'); await b.is('新的码', (l) => l.step?.status === 'WAITING' && l.step.n > n); await b.ask('login.close'); await b.open(); await quiet(200)
  assert.equal((await b.state()).view.at, 'list'); assert.equal(b.dws.did('auth login').length, 2); b.dws.set({ next: 'ok' }); await b.ask('login.start'); await b.at('SUCCESS'); assert.match(b.logs(), /登录取消了：换一个码，等了 \d+ 秒，停在 WAITING[\s\S]*登录取消了：点了返回/); assert.deepEqual(b.dws.did('skill'), [])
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
test('再加一家：原来的不退，默认账号换回原来那家；登录成功那一屏写的是刚登录的人；中途放弃、再扫同一家，都不动别的', async () => {
  const b = await pc({ in: [ME], login: { ...TWO, user_name: '小测二号' } }); await b.is('认出来', (l) => l.who); await b.ask('login.start'); await b.at('WAITING'); assert.equal((await b.state()).login.who!.name, '小测'); await b.ask('login.close'); await quiet(150); assert.deepEqual([b.dws.inside(), b.dws.now()], [['小测'], '假公司'])
  b.dws.set({ next: 'ok' }); await b.ask('login.start'); const s = await b.at('SUCCESS'); assert.deepEqual([s.login.step!.who, s.login.who], [{ name: '小测二号', org: '第二公司' }, { name: '小测', org: '假公司' }]); assert.deepEqual(s.login.all.map((x) => [x.org, x.current, x.state]), [['假公司', true, 'ok'], ['第二公司', false, 'ok']])
  assert.deepEqual([b.dws.now(), b.dws.inside(), b.dws.did('auth logout')], ['假公司', ['小测', '小测二号'], []]); assert.deepEqual(b.dws.did('profile switch').length, 1); assert.match(b.logs(), /默认账号要从「第二公司」换成「假公司」，因为刚登录了「第二公司」[\s\S]*默认账号换成「假公司」成功：.*profile switch，\d+ms，退出码 0/); assert.match(b.logs(), /现在一共登录着 2 家/)
  await b.ask('login.close'); b.dws.set({ login: ME }); await b.ask('login.start'); await b.at('SUCCESS'); assert.equal(b.dws.did('profile switch').length, 1); assert.deepEqual(b.dws.did('auth logout'), []); assert.ok(b.dws.did('auth').every((l) => !l.startsWith('auth logout') || l.includes('--profile'))); clean(b); assert.ok(!b.logs().includes(TWO.corp_id) && !b.logs().includes(TWO.user_id))
})
test('默认账号没换回来：写进最近问题，点一次换好就没了；原来的过期了就不换回去', async () => {
  const b = await pc({ in: [ME], login: TWO, next: 'ok', noSwitch: true }); await b.is('认出来', (l) => l.who); await b.ask('login.start'); await b.at('SUCCESS'); assert.equal(b.dws.now(), '第二公司'); const s = await b.is('说没换成', (_, x) => x.issues.some((i) => !i.endAt)); assert.match(s.issues[0]!.msg, /默认账号没换回「假公司」/); assert.match(b.logs(), /默认账号换成「假公司」失败：.*它说：换不了/)
  b.dws.set({ noSwitch: false }); const r = await b.ask('login.prefer', { key: s.login.all.find((x) => x.org === '假公司')!.key }); assert.deepEqual([r.ok, r.message, b.dws.now()], [true, '默认账号已换成「假公司」', '假公司']); await b.is('没了', (_, x) => !x.issues.some((i) => !i.endAt)); await b.close()
  const c = await pc({ in: [{ ...ME, state: 'gone' }], login: TWO, next: 'ok' }); await c.is('查过了', (l) => l.checked && l.all.length); await c.ask('login.start'); await c.at('SUCCESS'); assert.deepEqual([c.dws.now(), c.dws.did('profile switch')], ['第二公司', []]); assert.match(c.logs(), /原来那一家的登录过期了，不换回去/)
})
test('退出：只退指明的那一家，退默认的以后有新的默认，dws 没选就选剩下的里面最早登录的；都退了回到登录那一屏', async () => {
  const b = await pc({ in: [{ ...TWO, since: '2026-01-03T00:00:00Z' }, { ...THREE, since: '2026-01-02T00:00:00Z' }, { ...ME, since: '2026-01-04T00:00:00Z' }], noNext: true }); const s = await b.is('认出来', (l) => l.all.length === 3), key = (org: string) => s.login.all.find((x) => x.org === org)!.key; assert.equal(s.login.who!.org, '假公司')
  assert.deepEqual(await b.ask('login.out', { key: key('假公司') }), { ok: true, message: '已退出「假公司」' }); assert.deepEqual([b.dws.now(), b.dws.inside().length, b.dws.did('auth logout')], ['第三公司', 2, [`auth logout --profile ${idOf(ME)} | direct,zh`]]); assert.match(b.logs(), /要退出「假公司」：人点的，别的 2 家不动/); assert.match(b.logs(), /默认账号要从没有换成「第三公司」，因为退出的「假公司」是默认账号，dws 没有选新的，选剩下的里面最早登录的/)
  await b.ask('login.out', { key: key('第二公司') }); assert.equal(b.dws.now(), '第三公司'); assert.equal((await b.state()).view.at, 'list'); assert.deepEqual(await b.ask('login.out'), { ok: true, message: '已退出当前钉钉账号' }); const t = await b.state(); assert.deepEqual([t.login.who, t.login.all, t.view.at], [null, [], 'login']); assert.equal((await b.ask('login.out')).ok, false); assert.ok(b.dws.did('auth logout').every((l) => l.includes('--profile')))
})
test('名单怎么认：短的过期不算过期；读不出来的照原来的；没写是谁的不要；同名的公司带上人名', async () => {
  const p = (x: object) => ({ corpId: 'c1', corpName: '甲公司', userId: 'u1', userName: '小测', status: 'active', isCurrent: true, ...x }), later = new Date(Date.now() + 1e9).toISOString(), past = new Date(Date.now() - 1e9).toISOString(), one = (x: object) => readList([p(x)], []).all[0]?.state
  assert.deepEqual([one({}), one({ status: 'expired', refreshExpAt: later }), one({ status: 'expired', refreshExpAt: past }), one({ status: 'revoked' }), one({ status: 'unavailable' }), one({ userId: '' }), one({ refreshExpAt: '0001-01-01T00:00:00Z' })], ['ok', 'ok', 'expired', 'expired', undefined, undefined, 'ok'])
  const was = readList([p({})], []).all, kept = readList([p({ status: 'unavailable' })], was); assert.deepEqual([kept.all[0]!.state, kept.odd.length], ['ok', 1]); assert.deepEqual(readList([p({}), p({ userId: 'u2', userName: '小乙', isCurrent: false })], []).all.map((x) => x.label), ['甲公司（小测）', '甲公司（小乙）'])
})
test('认主人：对着登录着的每一家认，机器人建在不是默认的那家也认得出；都对不上就不认', async () => {
  const b = await pc({ in: [TWO, ME] }, {}, [BARE]); await b.is('认出来', (l) => l.all.length === 2); b.push('一是什么？', { senderCorpId: 'corp-else', senderStaffId: ME.user_id, conversationId: 'c1' }); assert.match((await b.letter()).body, /不是主人/); assert.equal(b.config().bindings[0].owner, null); b.push('是我。', { senderCorpId: TWO.corp_id, senderStaffId: TWO.user_id, conversationId: 'c2' }); assert.match((await b.letter(2)).body, /是主人本人/); await until('记下', () => b.config().bindings[0].owner?.staffId === TWO.user_id); assert.match(b.logs(), /公司和人都和这台电脑的钉钉登录一样，是「第二公司」/)
})
test('登录状态读不出来，不当成没登录，也不去出码', async () => {
  const b = await pc({ in: [{ ...ME, state: 'unavailable' }] }); await b.is('查过了', (l) => l.checked); await b.open(); await quiet(200); assert.equal((await b.state()).view.at, 'list'); assert.deepEqual(b.dws.did('auth login'), []); assert.match(b.logs(), /查不清钉钉登录着没有，.*「假公司」的登录读不出来/)
})
test('没有 dws：先问，写清下什么、多大、放哪；没点就不下载；点了才下，放在插件自己的文件夹；校验不对的不落地；没网说没网', async () => {
  const d = fakeDws(), m = await fakeMirror(d.code), b = await pc({}, { dwsCli: '', npmBase: m.base }), at = path.join(b.root, 'bin/dws'), get = () => b.ask('login.start', { agreed: true })
  try {
    await b.is('登录那一屏', (_, s) => s.view.at === 'login'); await b.open(); const t = (await b.at('ASK')).login.step!.tool!; assert.deepEqual([t.version, t.place, t.from], ['1.0.74', at, new URL(m.base).host]); await b.ask('login.start'); await b.at('ASK'); await quiet(200); assert.deepEqual([m.hits, existsSync(at)], [[], false]); assert.match(b.logs(), /先问要不要下载：版本 1\.0\.74/)
    m.spoil = true; await get(); assert.match((await b.at('ERROR')).login.step!.message, /校验不对，没有使用，也没有写到电脑上/); assert.ok(!existsSync(path.dirname(at))); assert.match(b.logs(), /登录工具校验不对，没有写到电脑上：.*应该是 \d+ 字节、SHA-512 .*下载到的是 \d+ 字节/)
    m.spoil = false; d.set({ noVersion: true }); await get(); await b.is('运行不了', (l) => /运行不了/.test(l.step?.message ?? '')); assert.ok(!existsSync(at)); d.set({ noVersion: false }); await get(); await b.at('WAITING'); assert.equal(statSync(at).mode & 0o777, 0o755); assert.deepEqual(readdirSync(path.dirname(at)), ['dws']); assert.ok(!existsSync(PLACE)); assert.match(b.logs(), /下载登录工具成功：127\.0\.0\.1:\d+\/dingtalk-workspace-cli-\S+-1\.0\.74\.tgz，HTTP 200/)
    const hits = m.hits.length; await b.ask('login.start'); await quiet(200); await b.at('WAITING'); assert.equal(m.hits.length, hits); assert.deepEqual((await b.state()).tool, { mine: { place: at, used: true }, old: null, ask: false })
    await b.ask('login.close'); const r = await b.ask('tool.remove', { which: 'mine' }) as { ok: boolean }; assert.ok(r.ok); assert.ok(!existsSync(path.dirname(at))); await b.is('没有了', (_, s) => !s.tool.mine); await b.ask('login.start'); await b.at('ASK')
  } finally { m.close() }
  await b.close(); const off = await pc({}, { dwsCli: '', npmBase: m.base }); await off.ask('login.start', { agreed: true }); await off.at('OFFLINE'); assert.match(off.logs(), /下载登录工具第 2 次失败：.*ECONNREFUSED/)
})
test('删 dws：它自己放在旁边的文件一起删；内容和清单对不上的、别人的，都不动', async () => {
  const sha = (x: string): string => createHash('sha256').update(x).digest('hex'), said: string[] = [], log = { say: (s: string) => said.push(s) } as never
  const put = (lib: string, owner = 'dws.runtimepayload', name = 'lib.so'): string => { const d = tmp(); for (const [f, t] of Object.entries({ dws: 'x', 'lib.so': lib, 'skt.bin': 'cfg', '.dws-runtime.lock': '', 别的程序: 'y', '.dws-runtime-manifest.json': JSON.stringify({ owner, manifest: { library: name, library_sha256: sha('lib'), config: 'skt.bin', config_sha256: sha('cfg') } }) })) writeFileSync(path.join(d, f), t); return d }
  const left = (d: string): string[] => { assert.equal(removeDws(path.join(d, 'dws'), log), ''); return readdirSync(d).sort() }
  assert.deepEqual(left(put('lib')), ['别的程序']); assert.deepEqual(left(put('改过了')), ['lib.so', '别的程序']); assert.match(said.join('\n'), /旁边的 lib\.so、skt\.bin[\s\S]*对不上，不动它/)
  assert.equal(left(put('lib', '别人')).length, 5); assert.ok(left(put('lib', undefined, '../lib.so')).includes('lib.so')); assert.match(seen(removeDws(path.join(tmp(), 'dws'), log)), /ENOENT/)
})
test('电脑上本来就有 dws：直接用，不问也不下载；旧版放的那份，日志里位置、大小、时间都对得上才提，点了才删；对不上的不提', async () => {
  const d = fakeDws(), logs = (size: number, at = Date.now()): string => { const dir = tmp(), t = new Date(at).toISOString(); writeFileSync(path.join(dir, `${t.slice(0, 10)}.log`), `${t} 取出登录工具成功：从 dws.tar.gz（9 字节）里取出 dws，${size} 字节，1ms\n${t} 登录工具装好了：${PLACE}，版本 1.0.70，一共 9ms\n`); return dir }, n = Buffer.byteLength(d.code), said: string[] = [], log = { say: (s: string) => said.push(s) } as never
  mkdirSync(path.dirname(PLACE), { recursive: true }); writeFileSync(PLACE, d.code, { mode: 0o755 })
  try {
    assert.equal(oldDws(logs(n), log), PLACE); assert.equal(oldDws(logs(n + 1), log), null); assert.equal(oldDws(logs(n, Date.now() - 3600000), log), null); assert.equal(oldDws(tmp(), log), null); assert.match(said.join('\n'), /位置、大小、时间都对得上[\s\S]*大小对不上[\s\S]*时间对不上[\s\S]*日志里没有放过它/)
    const b = await pc({}, { dwsCli: '' }); await b.ask('login.start'); await b.at('WAITING'); assert.deepEqual((await b.state()).tool, { mine: null, old: null, ask: false }); assert.equal((await b.ask('tool.remove', { which: 'old' }) as { ok: boolean }).ok, false); assert.ok(existsSync(PLACE)); await b.close()
    const from = logs(n), c = await pc({}, { dwsCli: '' }, [], (root) => cpSync(from, path.join(root, 'logs'), { recursive: true })); await c.is('提一句', (_, s) => s.tool.ask); assert.deepEqual((await c.state()).tool.old, { place: PLACE, used: true }); await c.ask('tool.keep'); assert.equal((await c.state()).tool.ask, false); assert.ok(existsSync(PLACE)); assert.ok((await c.ask('tool.remove', { which: 'old' }) as { ok: boolean }).ok); assert.ok(!existsSync(PLACE)); await c.is('没有了', (_, s) => !s.tool.old)
  } finally { rmSync(PLACE, { force: true }) }
})
test('手动连接的机器人：第一条私聊的公司和人都和登录一样，就是主人，那句话照样答；后面的不再问', async () => {
  const b = await pc({ in: [ME] }, {}, [BARE]); await b.is('认出来', (l) => l.who); b.push('帮我看看。', SAY); b.push('还有这个。', SAY); const s = await b.letter(); assert.match(s.body, /帮我看看。[\s\S]*还有这个。/); answer(b.dir, s, '好的'); assert.match(await b.said().then((x) => x.text), /好的/)
  const o = await until('记下主人', () => b.config().bindings[0].owner); assert.deepEqual([o.staffId, o.name], [ME.user_id, '小测']); assert.match(b.logs(), /公司和人都和这台电脑的钉钉登录一样/); clean(b)
})
test('有一样对不上就不认：公司不同、人不同、没给公司、在群里、没登录、刚刚退出了；口令照旧能用', async () => {
  const b = await pc({ in: [ME] }, {}, [BARE]); await b.is('认出来', (l) => l.who); let n = 0; const tries = [{ ...SAY, senderCorpId: 'corp-else' }, { ...SAY, senderStaffId: 'staff-000999' }, { senderNick: '小测' }, { ...SAY, conversationType: '2', isInAtList: true }]
  for (const x of tries) { b.push('一是什么？', { ...x, conversationId: `c${++n}` }); assert.match((await b.letter(n)).body, /不是主人/) } assert.equal(b.config().bindings[0].owner, null)
  b.dws.set({ in: [] }); b.push('一是什么？', { ...SAY, conversationId: 'c9' }); assert.match((await b.letter(++n)).body, /不是主人/); assert.equal(b.config().bindings[0].owner, null)
  await b.ask('owner.code', { id: 'x1' }); b.push((await b.live())!.code!.code, SAY); await until('口令认主人', () => b.config().bindings[0].owner?.staffId === ME.user_id)
})
// ---------- 谁是主人 ----------
const EVERY = { access: { list: [{ staffId: 'staff-000222', name: '乙' }] } }, HELPER = 'staff-000333', LEGACY = { staffId: HELPER, name: '帮忙的人', boundAt: 'x' }
test('还没认出主人时，谁来说话都按同事对待，带着那段提醒；群里、私聊都一样', async () => {
  const b = await pc({ in: [ME] }, {}, [B('x1', CLIENT, 'b1', { owner: null, ...EVERY })]); await b.is('认出来', (l) => l.who); let n = 0
  for (const x of [{ senderCorpId: ME.corp_id, senderStaffId: HELPER }, { senderCorpId: 'corp-else', senderStaffId: ME.user_id }, { senderStaffId: ME.user_id }, { senderCorpId: ME.corp_id, senderStaffId: ME.user_id, conversationType: '2', isInAtList: true }]) {
    b.push('帮我看看。', { ...x, conversationId: `c${++n}` }); const s = await b.letter(n); assert.ok(/不是主人/.test(s.body) && s.body.includes(colleague()) && !s.body.includes('是主人本人'), s.body)
  } assert.equal(b.config().bindings[0].owner, null); clean(b)
})
test('以前扫码记下的主人，核对一次：是同一家公司的别人就按同事对待；用这台电脑的人来说话就认作主人；名单不动；以后不再变', async () => {
  const b = await pc({ in: [ME] }, {}, [B('x1', CLIENT, 'b1', { owner: LEGACY, ...EVERY })]), one = () => b.config().bindings[0]; await b.is('认出来', (l) => l.who); b.push('是我扫的码。', { senderCorpId: ME.corp_id, senderStaffId: HELPER }); const s = await b.letter(); assert.ok(s.body.includes(colleague()), s.body); await until('不当主人了', () => !one().owner); assert.match(b.logs(), /原来记的主人不是用这台电脑的人/)
  b.push('现在是我。', { ...SAY, conversationId: 'c2' }); const t = await b.letter(2); assert.match(t.body, /是主人本人/); await until('记下', () => one().owner?.sure); assert.deepEqual([one().owner.staffId, one().access], [ME.user_id, EVERY.access])
  b.dws.set({ in: [{ ...ME, user_id: HELPER }] }); b.push('我登录了一下。', { senderCorpId: ME.corp_id, senderStaffId: HELPER, conversationId: 'c3' }); assert.ok((await b.letter(3)).body.includes(colleague())); assert.equal(one().owner.staffId, ME.user_id); clean(b)
})
test('以前记下的主人：换成真正的主人；本来就对的只记一笔；公司不一样、没登录的分不出，先不动', async () => {
  const a = await pc({ in: [ME] }, {}, [B('x1', CLIENT, 'b1', { owner: LEGACY })]); await a.is('认出来', (l) => l.who); a.push('是我。', SAY); assert.match((await a.letter()).body, /是主人本人/); await until('换了', () => a.config().bindings[0].owner.staffId === ME.user_id); assert.match(a.logs(), /换掉原来记的那个人/); await a.close()
  const same = { staffId: ME.user_id, name: '小测', boundAt: 'x' }, c = await pc({ in: [ME] }, {}, [B('x1', CLIENT, 'b1', { owner: same })]); await c.is('认出来', (l) => l.who); c.push('是我。', SAY); await until('记一笔', () => c.config().bindings[0].owner.sure); assert.match((await c.letter()).body, /是主人本人/); await c.close()
  for (const [who, x] of [[[ME], { senderCorpId: 'corp-else' }], [[], { senderCorpId: ME.corp_id }]] as const) { const d = await pc({ in: [...who] }, {}, [B('x1', CLIENT, 'b1', { owner: LEGACY })]); await d.is('查过了', (l) => l.checked); d.push('是我扫的码。', { ...x, senderStaffId: HELPER }); assert.match((await d.letter()).body, /是主人本人/); assert.deepEqual(d.config().bindings[0].owner, LEGACY); assert.match(d.logs(), /这次核对不了（.*），先照旧/); await d.close() }
})
const bare = (o = {}) => pc({}, {}, [B('x1', CLIENT, 'b1', { owner: null, ...o })])
test('还没有主人时发口令：前面说过别的也不挡着，对的照旧认', async () => {
  const b = await bare(); b.push('一是什么？'); assert.match((await b.letter()).body, /不是主人/); await b.ask('owner.code', { id: 'x1' }); b.push((await b.live())!.code!.code); assert.match((await b.said()).text, /认出来了，您是主人/); await until('记下主人', () => b.config().bindings[0].owner?.sure)
})
test('还没有主人时发错口令：照旧说没有认成，不交给 bot', async () => {
  const b = await bare(); await b.ask('owner.code', { id: 'x1' }); b.push('绑定-AAAAAAAA'); assert.match((await b.said()).text, /^没有认成：口令不对。$/); await quiet(300); assert.deepEqual([b.d.said.length, b.sent().length], [1, 0]); assert.equal(b.config().bindings[0].owner, null)
})
