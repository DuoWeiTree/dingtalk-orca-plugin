import { assert, mockHost, mountWorker, test as base } from 'orca/testing'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { BotRow as RawRow, Done as RawDone, Shown, State as RawState } from '../src/protocol'
import { waitScan } from '../src/dingtalk/registration'
import { createLog } from '../src/log'
import { localize } from '../src/text'
import * as worker from '../src/worker'
import { fakeDws, ME } from './dws'
import { asker, BOTS, CLIENT, fakeDing, fakeOrca, SCAN_URL, SCANNED, SECRET, seen, tmp } from './help'
/** 测试里看到的都是写成中文以后的样子，和面板上一样。要看英文的，自己拿 raw 再写。 */
type State = Shown<RawState>; type Done = Shown<RawDone>; type BotRow = Shown<RawRow>
const SAFE = { 'secrets.protection': { status: 'os-keyring' } }
type Opt = { /** null：什么都还没有的新电脑，连设置文件夹都没有。 */ config?: object | string | null; results?: Record<string, unknown>; secrets?: Record<string, string>; bots?: unknown; /** 这台电脑上登录着钉钉的人；不写就是没装 dws。 */ me?: object }
/** 假钉钉说扫码的是这个人。 */
const SCANNER = { ...ME, corp_id: SCANNED.corp_id, user_id: SCANNED.user_id }
/** 没通过的测试也要把后台停掉，不然它一直重连，整个测试退不出来。 */
const open = new Set<() => Promise<void>>()
const test = (name: string, fn: () => Promise<void>) => base(name, async () => { try { await fn() } finally { for (const f of open) await f() } })
/** 一台「新电脑」：空的统一目录、假 Orca、假钉钉。 */
async function box(o: Opt = {}) {
  const dir = tmp(), root = path.join(dir, 'home'), cfg = path.join(root, 'config.json'), ding = await fakeDing(); process.env.DINGTALK_ORCA_HOME = root; if (o.config !== null) mkdirSync(root)
  const base = { version: 1, options: { apiBase: ding.base, scanBase: ding.base, orcaCli: fakeOrca(dir, o.bots ?? BOTS), ...(o.me && { dwsCli: fakeDws({ in: [{ ...ME, ...o.me }] }).cli }) } }
  if (o.config !== null) writeFileSync(cfg, typeof o.config === 'string' ? o.config : JSON.stringify({ ...base, ...o.config }))
  let secrets = o.secrets ?? {}, host = mockHost({ results: { ...SAFE, ...o.results }, secrets }), w = await mountWorker(worker, { host })
  const until = async (what: string, ok: (s: State) => boolean): Promise<State> => { for (let i = 0; i < 300; i++) { const s = seen(await w.request('state.get')); if (ok(s)) return s; await new Promise((r) => setTimeout(r, 15)) } throw new Error(`没等到：${what}`) }
  const b = {
    dir, root, cfg, ding, until, w: () => w, host: () => host, vault: () => Object.keys(host.data().secrets as object).sort(),
    settle: () => until('检查完', (s) => !s.checking), ask: async (n: string, i?: unknown): Promise<Done> => seen(await asker(() => w.request as never)(n, i)) as Done, raw: (): Promise<RawState> => w.request('state.get'),
    /** 等这个 bot 的连接真的通了 */
    up: async (id: string): Promise<BotRow> => (await until(`${id} 通了`, (s) => !s.checking && s.rows.find((r) => r.botId === id)?.connection?.live?.since !== undefined && s.rows.find((r) => r.botId === id)!.connection!.health.word === '已连接')).rows.find((r) => r.botId === id)!,
    row: async (id: string): Promise<BotRow> => (await b.settle()).rows.find((r) => r.botId === id)!, scan: (botId = 'b1') => b.ask('connect.scan', { botId }), noScan: () => until('没有扫码了', (s) => !s.scan && !s.checking), status: (x: string) => until(`扫码状态 ${x}`, (s) => s.scan?.status === x && !s.checking),
    config: () => JSON.parse(readFileSync(cfg, 'utf8')), logs: () => [...w.logs, ...readdirSync(path.join(root, 'logs')).map((f) => readFileSync(path.join(root, 'logs', f), 'utf8'))].join('\n'),
    everything: () => [b.logs(), JSON.stringify(w.posts), readFileSync(cfg, 'utf8'), existsSync(path.join(dir, 'calls.txt')) ? readFileSync(path.join(dir, 'calls.txt'), 'utf8') : ''].join('\n'),
    async restart() { secrets = { ...host.data().secrets as Record<string, string> }; await w.deactivate(); host = mockHost({ results: { ...SAFE, ...o.results }, secrets }); w = await mountWorker(worker, { host }) },
    async close() { open.delete(b.close); await w.deactivate(); ding.close() },
    async end() { await b.close(); assert.deepEqual(w.refusals, []) }
  }
  open.add(b.close); return b
}
const bar = (b: Awaited<ReturnType<typeof box>>) => (b.host().callsOf('statusBar.update').at(-1) as { text: string }).text
const LINKED = { id: 'x1', robot: { clientId: CLIENT }, bot: { id: 'b1', name: '小甲' }, owner: { staffId: 'staff-000111', name: '甲', boundAt: 'x' } }, KEY = { 'robot.clientSecret.x1': SECRET }

test('第一次装：列出每个 bot，都没连，也没有报错，不去找钉钉', async () => {
  const b = await box(), s = await b.settle(); assert.equal(s.overall.text, '钉钉：未登录'); assert.equal(bar(b), s.overall.text); assert.deepEqual(s.problems, []); assert.deepEqual(s.rows.map((r) => [r.botName, r.paused, r.connection]), [['小甲', false, null], ['小乙', true, null]])
  assert.deepEqual([b.ding.seen, b.ding.calls, s.issues, s.rows.map((r) => r.foundAt)], [[], [], [], [0, 0]]); await b.end()
})
test('别的电脑上的 bot：不显示，也不让在这里连', async () => {
  const b = await box({ bots: { ok: true, result: { bots: [...BOTS.result.bots, { id: 'r1', name: '小丙', paused: false, server: { name: '机房', on: '机房' } }] } } }), s = await b.settle()
  assert.deepEqual(s.rows.map((r) => r.botId), ['b1', 'b2']); assert.ok(!JSON.stringify(s).includes('小丙')); assert.match((await b.scan('r1')).message, /「机房」那台电脑上/); assert.deepEqual(b.ding.calls, []); await b.end()
})
test('扫码连接：一步步的状态都给面板；连好后主人、机器人名字自动记下；重启后还在', async () => {
  const b = await box({ me: SCANNER }); await b.settle(); b.ding.polls = ['WAITING', 'SCANNED', 'CREATING', 'SELECTING', 'CREATING', 'PUBLISHING', 'APPROVING', 'SUCCESS']; assert.ok((await b.scan()).ok); const s = await b.status('SUCCESS'); assert.match(s.scan!.message, /「小甲」已经连上钉钉机器人「小甲助手」/)
  const steps = [...new Set((b.w().posts as { event?: string; payload?: State }[]).map((p) => p.payload?.scan).filter(Boolean).map((x) => `${x!.status}${x!.qr ? '+码' : ''}`))]; assert.deepEqual(steps, ['STARTING', 'WAITING+码', 'SCANNED', 'CREATING', 'SELECTING', 'PUBLISHING', 'APPROVING', 'SUCCESS'])
  const c = (await b.up('b1')).connection!; assert.deepEqual([c.robotName, c.health.word, c.ownerName, c.files], ['小甲助手', '已连接', '扫码的人', 'list']); await b.until('状态栏', () => bar(b) === '钉钉：连着 1 个')
  const saved = b.config().bindings; assert.equal(saved.length, 1); assert.equal(saved[0].owner.staffId, 'fake-staff-one'); assert.equal(saved[0].robot.corpId, SCANNED.corp_id, '是哪家公司的也存着'); assert.ok(!b.logs().includes(SCANNED.corp_id)); await b.until('刚连上就去看了一次', () => /刚扫码连上（人点的），1 个/.test(b.logs()) && /dev app get，.*人点的/.test(b.logs())); assert.equal(statSync(b.cfg).mode & 0o777, 0o600); assert.deepEqual(b.vault(), [`robot.clientSecret.${saved[0].id}`])
  assert.deepEqual(b.ding.calls.slice(0, 2).map((x) => x.body), [{}, { nonce: 'nonce-never-log', mode: 'STREAM', settings: '{"defaultRobotName":"小甲"}' }])
  assert.deepEqual(s.view, { at: 'connect', botId: 'b1' }); await b.ask('connect.cancel'); const z = await b.settle(); assert.deepEqual([z.scan, z.view], [null, { at: 'list' }]); await b.restart(); await b.up('b1'); await b.end()
})
test('扫码的密钥、编号、二维码地址、人员 ID，不进日志、文件、命令行，也不给面板', async () => {
  const b = await box(); await b.settle(); b.ding.polls = ['WAITING', 'SUCCESS']; await b.scan(); await b.status('SUCCESS'); const all = b.everything(), log = b.logs()
  assert.ok(!all.includes(SECRET) && !all.includes('device-code')); assert.ok(!all.includes('never-log')); for (const x of ['never-log', 'fake-staff-one', 'fake-corp-one', CLIENT]) assert.ok(!log.includes(x), x)
  assert.match(log, /扫码 init 成功：http:\S+，HTTP 200，\d+ms/); assert.match(log, /扫码状态：WAITING/); assert.match(log, /扫码结束：SUCCESS/); await b.end()
})
test('bot 不在、密码库用不了：不发起，也不去找钉钉', async () => {
  const b = await box(); await b.settle(); assert.match((await b.scan('nope')).message, /没有这个 bot/); assert.deepEqual(b.ding.calls, []); await b.end()
  const n = await box({ results: { 'secrets.protection': { status: 'unavailable' } } }), s = await n.settle(); assert.equal(s.canKeep, false); assert.deepEqual(s.problems.map((p) => [p.id, p.blocks]), [['keyring', true]]); assert.match(s.problems[0]!.how, /密钥环/); assert.match((await n.scan()).message, /密码库用不了/); assert.match((await n.ask('connect.manual', { botId: 'b1', clientId: CLIENT, clientSecret: SECRET })).message, /密码库用不了/); assert.deepEqual([n.ding.calls, n.ding.seen], [[], []]); assert.ok(!n.everything().includes(SECRET)); await n.end()
})
test('要二维码失败：说原因，不自动重发；地址不是钉钉的就不用', async () => {
  const b = await box(); await b.settle()
  for (const step of ['init', 'begin']) { b.ding.fail = step; b.ding.calls = []; const d = await b.scan(); assert.ok(!d.ok); assert.match(d.message, /连不上/); assert.equal(b.ding.calls.filter((c) => c.step === step).length, 1) }
  b.ding.fail = ''; for (const u of ['http://login.dingtalk.com/x', 'https://dingtalk.com.evil.example/x', 'https://evildingtalk.com/x', 'https://a:b@login.dingtalk.com/x', '']) { b.ding.begin = { verification_uri_complete: u }; assert.match((await b.scan()).message, /看不懂/) }
  assert.equal((await b.status('ERROR')).scan!.qr, null); assert.deepEqual(b.vault(), []); await b.end()
})
test('没建成、过期、回答看不懂：各说各的，什么都不存；接着能换新码；抖几下不影响，也留了记录', async () => {
  const b = await box(); await b.settle()
  for (const [polls, status, re] of [[['SCANNED', 'FAIL'], 'FAIL', /没有建成/], [['EXPIRED'], 'EXPIRED', /^$/], [[{ status: 'WHAT' }], 'ERROR', /看不懂/], [[{ status: 'SUCCESS', client_id: 'c' }], 'ERROR', /没给凭据/], [[400], 'ERROR', /HTTP 400/], [[{ errcode: 88 }], 'ERROR', /88/]] as const) { b.ding.polls = [...polls]; assert.ok((await b.scan()).ok); assert.match((await b.status(status)).scan!.message, re) }
  assert.equal(b.config().bindings, undefined); assert.deepEqual(b.vault(), []); b.ding.polls = ['WAITING', 503, 502, 'SCANNED', 'SUCCESS']; assert.ok((await b.scan()).ok); await b.status('SUCCESS'); assert.match(b.logs(), /恢复了，之前连着 2 次/); await b.end()
})
test('等的时候断网：一直重试，面板说一声；恢复了就接着走；到期才停', async () => {
  const b = await box(); await b.settle(); b.ding.polls = ['SCANNED', 503, 503, 503, 503, 503, 'APPROVING']; await b.scan(); await b.until('说断了', (s) => /一直重试/.test(s.scan!.message)); assert.equal((await b.status('APPROVING')).scan!.message, ''); assert.match(b.logs(), /之前连着 5 次/); await b.ask('connect.cancel'); await b.noScan()
  b.ding.polls = [503]; b.ding.begin = { expires_in: 0.4 }; await b.scan(); await b.status('EXPIRED'); b.ding.polls = ['APPROVING']; await b.scan(); assert.match((await b.status('FAIL')).scan!.message, /等审批超时/); await b.end()
})
test('还没人扫的码直接换掉；已经扫了的，别的 bot 要等它完；取消后就不再问了', async () => {
  const b = await box(); await b.settle(); await b.scan(); assert.ok((await b.scan('b2')).ok); assert.equal((await b.status('WAITING')).scan!.botId, 'b2'); b.ding.polls = ['SCANNED']; await b.status('SCANNED'); assert.match((await b.scan()).message, /「小乙」还没连完/); assert.equal((await b.settle()).scan!.botId, 'b2'); assert.ok((await b.scan('b2')).ok); assert.equal((await b.ask('connect.cancel')).message, '已取消等待'); await b.noScan(); await b.until('清掉', () => !b.vault().length); const n = b.ding.calls.length; await new Promise((r) => setTimeout(r, 120)); assert.equal(b.ding.calls.length, n); assert.deepEqual(b.vault(), []); await b.end()
})
test('连接的码怎么结束的，日志里都有一句：是谁的、为什么、等了多久；还在等也说一声', async () => {
  const b = await box(), end = (re: RegExp) => b.until(`日志 ${re}`, () => re.test(b.logs())); await b.settle(); const S = '等了 \\d+ 秒'
  await b.scan(); await b.status('WAITING'); await b.ask('view.set', { at: 'list' }); await b.ask('view.set', { at: 'connect', botId: 'b1' }); assert.match(b.logs(), /「小甲」离开了二维码那一屏，还在后台等扫码[\s\S]*「小甲」回到二维码那一屏/); await b.scan('b2'); await end(new RegExp(`「小甲」扫码结束：这个码没人扫，换新的了，${S}`))
  await b.status('WAITING'); await b.ask('connect.cancel'); await end(new RegExp(`「小乙」扫码结束：CANCELLED（取消了），${S}，最后的状态 WAITING`)); await b.noScan()
  b.ding.polls = ['EXPIRED']; await b.scan(); await end(new RegExp(`「小甲」扫码结束：EXPIRED（过期了），${S}`)); b.ding.polls = ['FAIL']; await b.scan(); await end(new RegExp(`「小甲」扫码结束：FAIL，${S}`)); b.ding.polls = ['APPROVING']; await b.scan(); await b.status('APPROVING'); await b.restart(); await end(new RegExp(`「小甲」插件要停了，这个码先不问，下次启动接着等：${S}，最后的状态 APPROVING，码还有 `)); b.ding.polls = ['SUCCESS']; await end(new RegExp(`「小甲」扫码结束：SUCCESS，${S}`)); await b.end()
  let n = 0; const d = await fakeDing(), stop = new AbortController(); d.polls = ['WAITING']; await waitScan(d.base, { deviceCode: 'x', url: SCAN_URL, expiresAt: Date.now() + 5000, intervalMs: 10 }, () => {}, stop.signal, createLog(() => {}), 1000, () => { if (++n === 2) stop.abort() }, 30); assert.equal(n, 2); d.close()
})
test('等审批时插件重启：接着等，不用重新扫；过期的就说过期', async () => {
  const b = await box({ me: SCANNER }); await b.settle(); b.ding.polls = ['APPROVING']; await b.scan(); await b.status('APPROVING'); assert.deepEqual(b.vault(), ['connect.pending']); await b.restart(); b.ding.polls = ['SUCCESS']; await b.up('b1'); await b.noScan(); assert.equal(b.ding.calls.filter((c) => c.step === 'begin').length, 1); assert.ok(!b.vault().includes('connect.pending')); await b.end()
  const e = await box({ secrets: { 'connect.pending': JSON.stringify({ botId: 'b1', botName: '小甲', ticket: { deviceCode: 'd-never-log', url: SCAN_URL, expiresAt: 1, intervalMs: 10 } }) } }); await e.status('EXPIRED'); assert.deepEqual([e.vault(), e.ding.calls], [[], []]); await e.end()
})
test('机器人建好了但存不下来：说清楚，不留半截设置', async () => {
  const b = await box({ results: { 'secrets.set': (p: { key: string }) => { if (p.key !== 'connect.pending') throw new Error('存不进去'); return { ok: true } } } }); await b.settle(); b.ding.polls = ['SUCCESS']; await b.scan(); assert.match((await b.status('ERROR')).scan!.message, /已经在钉钉建好.*存不进去/); assert.equal(b.config().bindings, undefined); await b.end()
})
test('手动连接：填错不存；连不上时存下但说明；主人还不知道就直说；密钥不外漏', async () => {
  const b = await box(); await b.settle(); const put = (o: object) => b.ask('connect.manual', { botId: 'b1', clientId: ` ${CLIENT} `, clientSecret: `${SECRET}\n`, ...o })
  for (const bad of [{ clientId: '' }, { clientSecret: 'a b c d e f' }, { clientSecret: '短' }]) assert.ok(!(await put(bad)).ok); const w = await put({ clientSecret: 'wrong-secret' }); assert.match(w.message, /不认这个机器人 ID 和密钥，没有保存/); assert.ok(!w.message.includes('wrong-secret')); assert.equal(b.config().bindings, undefined)
  assert.ok((await put({})).ok); const c = (await b.row('b1')).connection!; assert.deepEqual([c.health.word, c.robotName, c.ownerName], ['要认主人', '机器人 fake…', '']); assert.match((await put({ botId: 'b2' })).message, /已连在另一个 bot「小甲」上/); b.ding.mode = 'busy'; assert.match((await put({})).message, /没核对成/); assert.equal((await b.row('b1')).connection!.health.word, '要认主人'); assert.ok(!b.everything().includes(SECRET)); assert.ok(!b.logs().includes(CLIENT)); await b.end()
})
test('读得懂旧版的设置：原样能用，不改文件；只存了凭据的那种，可以直接交给一个 bot', async () => {
  const b = await box({ config: { bindings: [LINKED, { id: 'x2', source: 'robot', robot: { clientId: 'client-two' } }] }, secrets: { ...KEY, 'robot.clientSecret.x2': SECRET } }), before = readFileSync(b.cfg, 'utf8'), s = await b.settle(); assert.equal((await b.up('b1')).connection!.ownerName, '甲'); assert.deepEqual(s.spare, [{ id: 'x2', robotName: '机器人 clie…' }]); assert.equal(readFileSync(b.cfg, 'utf8'), before)
  assert.ok((await b.ask('connect.spare', { botId: 'b2', id: 'x2' })).ok); const t = await b.settle(); assert.deepEqual(t.spare, []); assert.equal(t.rows.find((r) => r.botId === 'b2')!.connection!.id, 'x2'); assert.ok(!(await b.ask('connect.spare', { botId: 'b2', id: 'x2' })).ok); await b.end()
})
test('连接出了各种问题，各说各的；点一下能做什么也标出来', async () => {
  for (const [bots, secrets, x, word, act] of [[BOTS, {}, {}, '需重连', 'reconnect'], [BOTS, { 'robot.clientSecret.x1': 'wrong-secret' }, {}, '需重连', 'reconnect'], [BOTS, KEY, { bot: { id: 'b2', name: '小乙' } }, 'bot 暂停了', ''], [BOTS, KEY, { bot: { id: 'gone', name: '旧的' } }, 'bot 没了', '']] as const) { const b = await box({ config: { bindings: [{ ...LINKED, ...x }] }, bots, secrets }), r = (await b.settle()).rows.find((y) => y.connection)!; assert.deepEqual([r.connection!.health.word, r.connection!.health.act, r.gone], [word, act, word === 'bot 没了']); assert.ok(r.connection!.health.detail); assert.equal((await b.settle()).issues[0]!.badge, word); await b.end() }
  const b = await box({ config: { bindings: [LINKED] }, bots: { ok: false, error: { code: 'down' } }, secrets: KEY }), s = await b.settle(); assert.deepEqual(s.problems.map((p) => p.id), ['bots']); assert.equal(s.rows[0]!.gone, false); await b.up('b1'); await b.end()
})
test('重新连接：换成新机器人，还是那一行；主人、名单都重来，旧密钥不留', async () => {
  const b = await box({ me: SCANNER, config: { bindings: [{ ...LINKED, robot: { clientId: 'old-client' }, access: { files: 'owner', list: [{ staffId: 'staff-000222', name: '乙' }] }, note: '看不懂的项' }] }, secrets: { 'robot.clientSecret.x1': 'wrong-secret' } }); await b.settle(); b.ding.polls = ['SUCCESS']; await b.scan(); await b.status('SUCCESS')
  const [x, ...more] = b.config().bindings; assert.deepEqual([more.length, x.id, x.robot.clientId, x.owner.staffId, x.access, x.note], [0, 'x1', CLIENT, 'fake-staff-one', { files: 'owner', list: [] }, '看不懂的项']); assert.equal((b.host().data().secrets as Record<string, string>)['robot.clientSecret.x1'], SECRET); await b.end()
})
const OLD = { files: 'list', list: [{ staffId: 'staff-000222', name: '乙' }] }, KEPT = { ...LINKED, owner: { staffId: 'fake-staff-one', name: '甲', boundAt: 'x' }, access: OLD }
test('重新连接：还是同一个机器人、同一个人扫，主人、名单都照旧，不多说；手动填同一个也一样', async () => {
  const b = await box({ config: { bindings: [KEPT] }, secrets: { 'robot.clientSecret.x1': 'wrong-secret' } }); await b.settle(); b.ding.polls = ['SUCCESS']; await b.scan(); assert.equal((await b.status('SUCCESS')).scan!.note, ''); const same = () => { const [x, ...more] = b.config().bindings; assert.deepEqual([more.length, x.owner, x.access], [0, KEPT.owner, OLD]) }; same()
  assert.equal((await b.up('b1')).connection!.list.length, 1); const d = await b.ask('connect.manual', { botId: 'b1', clientId: CLIENT, clientSecret: SECRET }); assert.ok(d.ok && !/清空/.test(d.message)); same(); await b.end()
})
test('扫码的人不一定是主人：和这台电脑的钉钉登录对得上才直接认；别的不猜，日志写明是哪一种', async () => {
  const SEEN = { status: 'SUCCESS', ...SCANNED }, NONE = { ...SEEN, corp_id: undefined }
  for (const [me, end, why, yes] of [[SCANNER, SEEN, /直接认作主人/, true], [SCANNER, NONE, /钉钉没给公司编号，先不当主人/, false], [undefined, SEEN, /没有登录钉钉，先不当主人/, false], [{ ...SCANNER, user_id: 'staff-000444' }, SEEN, /公司一样，人不是登录着的那个，先不当主人/, false], [{ ...SCANNER, corp_id: 'corp-else' }, SEEN, /公司和这台电脑的钉钉登录不一样，先不当主人/, false]] as const) {
    const b = await box({ me }); await b.settle(); b.ding.polls = [end as never]; await b.scan(); await b.status('SUCCESS'); const x = b.config().bindings[0], word = (await b.settle()).rows[0]!.connection!.health.word
    assert.match(b.logs(), why); assert.deepEqual([x.owner?.staffId, x.owner?.sure, word === '要认主人'], yes ? [SCANNED.user_id, true, false] : [undefined, undefined, true]); assert.ok(!b.logs().includes(SCANNED.corp_id)); await b.end()
  }
})
test('重新连接：同一个机器人，来帮忙的人扫的：原来的主人、名单都不动', async () => {
  const kept = { ...KEPT, owner: { ...KEPT.owner, staffId: 'staff-000333', sure: true } }, b = await box({ me: { ...SCANNER, user_id: 'staff-000333' }, config: { bindings: [kept] }, secrets: KEY }); await b.settle(); b.ding.polls = ['SUCCESS']; await b.scan(); assert.equal((await b.status('SUCCESS')).scan!.note, ''); const x = b.config().bindings[0]; assert.deepEqual([x.owner, x.access], [kept.owner, OLD]); await b.end()
})
test('重新连接：换了机器人或换了主人，名单清空并写一句；没在看那一屏也留着，点了才收', async () => {
  for (const [x, note] of [[{ robot: { clientId: 'old-client' } }, '换了机器人，名单已清空'], [{ owner: { ...KEPT.owner, staffId: 'staff-000333' } }, '主人换了，名单已清空'], [{ robot: { clientId: 'old-client' }, access: { files: 'list' } }, '']] as const) {
    const b = await box({ me: SCANNER, config: { bindings: [{ ...KEPT, ...x }] }, secrets: KEY }); await b.settle(); b.ding.polls = ['WAITING']; await b.scan(); await b.ask('view.set', { at: 'list' }); b.ding.polls = ['SUCCESS']; if (note) assert.equal((await b.status('SUCCESS')).scan!.note, note); else await b.noScan()
    const a = b.config().bindings[0]; assert.deepEqual([a.owner.staffId, a.access.list], ['fake-staff-one', []]); await b.ask('connect.cancel'); assert.equal((await b.settle()).scan, null); await b.end()
  }
})
test('断开：这边的设置和密钥都删掉，别的连接不受影响', async () => {
  const b = await box({ config: { bindings: [LINKED, { ...LINKED, id: 'x2', robot: { clientId: 'client-two' }, bot: { id: 'b2', name: '小乙' } }] }, secrets: { ...KEY, 'robot.clientSecret.x2': SECRET } }); await b.settle(); assert.ok((await b.ask('connection.remove', { id: 'x1' })).ok); assert.deepEqual(b.config().bindings.map((x: { id: string }) => x.id), ['x2']); assert.deepEqual(b.vault(), ['robot.clientSecret.x2']); assert.equal((await b.row('b1')).connection, null); assert.ok(!(await b.ask('connection.remove', { id: 'x1' })).ok); await b.end()
})
test('老设置升级上来：原来管着的，「最近问题」里各说一次、日志一行，那几项去掉；所有人、没有这几项的不说；别的设置不动；重启、清空以后也不再说', async () => {
  const one = (n: number, o: object) => ({ id: `x${n}`, robot: { clientId: `c-${n}`, name: `助手${n}` }, bot: { id: `b${n}`, name: `小${n}` }, owner: LINKED.owner, keep: n, ...o }), list = [{ staffId: 'staff-000222', name: '乙' }], sure = (who: string, n: number) => ({ confirmed: { botId: `b${n}`, who, at: 'x' } })
  const bindings = [one(1, { access: { who: 'owner', files: 'owner', outside: 'silent', reply: '不行' }, ...sure('owner', 1) }), one(2, { access: { who: 'list', list, files: 'list' }, ...sure('list', 2) }), one(3, { access: { who: 'everyone', list }, ...sure('everyone', 3) }), one(4, { access: { list } }), one(5, {}), { id: 'x6', robot: { clientId: 'c-6' }, access: { who: 'owner' } }]
  const b = await box({ config: { bindings, future: 1 }, bots: { ok: true, result: { bots: [1, 2, 3, 4, 5].map((n) => ({ ...BOTS.result.bots[0], id: `b${n}`, name: `小${n}` })) } } }), s = await b.settle(), told = (x: State) => x.issues.filter((i) => i.told).map((i) => [i.source, i.badge, i.endAt > 0, i.msg]).sort(), say = (n: number, was: string) => [`小${n}`, '有变化', true, `这一版起，搜得到「助手${n}」的人发消息它都会理（原来：${was}）。谁能搜到它，由公司管理员在钉钉里管。`], want = [say(1, '只有主人'), say(2, '主人和名单里的人')]
  assert.deepEqual(told(s), want); assert.ok(!s.overall.tip.includes('有变化')); const c = b.config(); assert.deepEqual(c.bindings.map((x: { access?: object }) => x.access), [{ files: 'owner' }, { list, files: 'list' }, { list }, { list }, undefined, {}]); assert.ok(!JSON.stringify(c).includes('confirmed')); assert.deepEqual([c.future, c.bindings[0].keep, c.bindings[0].owner.staffId], [1, 1, 'staff-000111'])
  const lines = () => b.logs().split('\n').filter((l) => l.includes('从这一版起，搜得到它的人发消息都理')), n = lines().length; assert.equal(new Set(lines().map((l) => l.match(/「小\d」.*/)![0])).size, 2); assert.match(b.logs(), /设置文件里「谁可以找它」那几项用不着了，去掉了：4 个连接/)
  await b.restart(); assert.deepEqual(told(await b.settle()), want); assert.ok((await b.ask('issues.clear')).ok); await b.restart(); assert.deepEqual(told(await b.settle()), []); assert.ok(lines().length <= n, '只说一次'); await b.end()
})
test('可选设置：改、恢复默认、超出范围会拦住', async () => {
  const b = await box(); await b.settle(); assert.ok((await b.ask('options.save', { values: { holdSeconds: '90', keepDays: '30' } })).ok); assert.equal((await b.settle()).options.holdSeconds, 90)
  for (const values of [{ holdSeconds: '5' }, { holdSeconds: 'abc' }, { scanBase: 'https://evil.example' }]) assert.ok(!(await b.ask('options.save', { values })).ok); assert.ok((await b.ask('options.save', { values: { holdSeconds: '' } })).ok); assert.equal((await b.settle()).options.holdSeconds, 60); assert.equal(b.config().options.keepDays, 30); await b.end()
})
test('设置文件坏了：说出来，不许连接，也不动它；改好后重新检查就恢复', async () => {
  const b = await box({ config: '{ oops' }), s = await b.settle(); const p = s.problems.find((x) => x.id === 'home')!; assert.ok(p.blocks); assert.match(p.how, /config\.json/); assert.ok(!(await b.scan()).ok); assert.equal(readFileSync(b.cfg, 'utf8'), '{ oops'); assert.deepEqual([b.ding.calls, b.vault()], [[], []])
  writeFileSync(b.cfg, '{}'); assert.match(String(await b.w().command('check')), /面板/); assert.ok(!(await b.settle()).problems.some((x) => x.id === 'home')); await b.end()
})
test('机密存储坏了：不会崩，说得清楚', async () => {
  const b = await box({ config: { bindings: [LINKED] }, results: { 'secrets.get': () => { throw new Error('存储坏了') }, 'secrets.protection': () => { throw new Error('查不了') } } }), s = await b.settle(); assert.deepEqual(s.problems.map((p) => p.id), ['keyring']); assert.match(s.rows[0]!.connection!.health.detail, /机密存储读不出来/); await b.end()
})

// ---------- 界面语言 ----------
const CJK = /[\u3400-\u9fff]/
/** 这台电脑的系统语言换成英文，用完换回来。 */
const enSystem = async (fn: () => Promise<void>): Promise<void> => { const was = process.env.LC_ALL; process.env.LC_ALL = 'en_US.UTF-8'; try { await fn() } finally { process.env.LC_ALL = was } }
type Box = Awaited<ReturnType<typeof box>>
/** 记着的 Orca 界面语言；没记过是 null。 */
const kept = (b: Box): string | null => { const f = path.join(b.root, 'locale.json'); return existsSync(f) ? readFileSync(f, 'utf8') : null }
const bars = (b: Box): string[] => (b.host().callsOf('statusBar.update') as { text: string; tooltip: string }[]).flatMap((c) => [c.text, c.tooltip])
const here = (b: Box, locale: string) => b.w().request('panel.here', { locale })

test('从旧版升上来（有设置文件，没记过 Orca 的语言）：系统是英文也先用中文；面板报来才照 Orca 的，记下来，重启还照它；设置文件一个字没动', () => enSystem(async () => {
  const b = await box({ config: { bindings: [LINKED] }, secrets: KEY }), before = readFileSync(b.cfg, 'utf8'); await b.up('b1'); await b.until('状态栏', () => bar(b) === '钉钉：连着 1 个')
  assert.ok(bars(b).every((x) => !/DingTalk/.test(x)), bars(b).join('｜')); const r = await b.raw(); assert.deepEqual([r.lang, r.language], ['zh', 'auto']); assert.equal(kept(b), null, '面板没报以前不记')
  assert.match(b.logs(), /界面语言：中文（启动；设置里选的 auto，Orca 报的 还没报过，旧版升上来的先用中文，系统 en_US\.UTF-8）/)
  await here(b, 'en-US'); await b.until('状态栏换成英文', () => bar(b) === 'DingTalk: 1 connected'); assert.equal((await b.raw()).lang, 'en'); assert.equal(kept(b), '{"orca":"en-US"}'); assert.match(b.logs(), /界面语言：英文（面板报来 Orca 的界面语言；设置里选的 auto，Orca 报的 en-US，系统/)
  await b.restart(); await b.up('b1'); await b.until('状态栏', () => bar(b) === 'DingTalk: 1 connected'); assert.ok(bars(b).every((x) => !CJK.test(x.replaceAll('小甲', ''))), `重启以后从头就是英文（bot 的名字不算）：${bars(b).join('｜')}`); assert.equal((await b.raw()).lang, 'en')
  await here(b, 'zh-CN'); await b.until('又换回中文', () => bar(b) === '钉钉：连着 1 个'); assert.equal(kept(b), '{"orca":"zh-CN"}'); await here(b, 'zh-CN'); await here(b, ''); assert.equal((await b.raw()).lang, 'zh', '没报的那一次不算')
  assert.equal(readFileSync(b.cfg, 'utf8'), before, '设置文件变了'); await b.end()
}))
test('新装的（设置文件夹都还没有）：照系统语言，记一笔；面板没开过，重启也不会当成旧版；面板报了就照 Orca', () => enSystem(async () => {
  const b = await box({ config: null }), s = await b.raw(); await b.settle(); assert.equal(s.lang, 'en'); assert.ok(bars(b).length && bars(b).every((x) => /^DingTalk: /.test(x) && !CJK.test(x)), bars(b).join('｜')); assert.equal(kept(b), '{"orca":""}')
  assert.match(b.logs(), /界面语言：英文（启动；设置里选的 auto，Orca 报的 还没报过，系统 en_US\.UTF-8）/); const en = localize(await b.raw(), 'en'); assert.ok(en.problems.length && !CJK.test(JSON.stringify(en)), `英文界面里还有中文：${JSON.stringify(en).match(/.{0,30}[\u3400-\u9fff].{0,30}/)?.[0]}`)
  await b.restart(); await b.settle(); assert.equal((await b.raw()).lang, 'en'); assert.ok(bars(b).every((x) => !CJK.test(x)), bars(b).join('｜')); assert.ok(!/旧版升上来/.test(b.logs()))
  await here(b, 'zh-Hans-CN'); await b.until('照 Orca 换成中文', () => /^钉钉：/.test(bar(b))); assert.equal(kept(b), '{"orca":"zh-Hans-CN"}'); await b.end()
}))
test('新装的，系统是中文：就是中文', async () => { const b = await box({ config: null }); await b.settle(); assert.equal((await b.raw()).lang, 'zh'); assert.ok(bars(b).every((x) => /^钉钉：/.test(x)), bars(b).join('｜')); await b.end() })
test('手动换语言：马上生效，正显示着的问题和状态栏跟着换；写进设置，重启还记得；选了的不跟 Orca，选回跟随才跟；不认识的不收；全部删除后回到跟随', async () => {
  const b = await box({ results: { 'secrets.protection': { status: 'unavailable' } } }), s = await b.settle(); assert.match(s.problems[0]!.how, /密钥环/); assert.match(bar(b), /^钉钉：/)
  assert.deepEqual(await b.ask('lang.set', { language: 'en' }), { ok: true, message: '已保存' }); const r = await b.raw(); assert.deepEqual([r.lang, r.language], ['en', 'en']); await b.until('状态栏', () => /^DingTalk: /.test(bar(b)) && !CJK.test(bars(b).at(-1)!))
  const en = localize(r, 'en'); assert.equal(en.problems.length, 1); assert.ok(!CJK.test(JSON.stringify([en.overall, en.problems, en.issues.map((i) => [i.badge, i.msg])])), JSON.stringify(en.problems)); assert.match(localize(r, 'zh').problems[0]!.how, /密钥环/, '同一份情况，两种语言都写得出来')
  assert.equal(b.config().options.language, 'en'); assert.match(b.logs(), /界面语言：英文（改了设置；设置里选的 en/)
  await b.restart(); await b.settle(); assert.equal((await b.raw()).lang, 'en'); assert.ok(bars(b).every((x) => !CJK.test(x)), bars(b).join('｜'))
  await here(b, 'zh-CN'); assert.equal((await b.raw()).lang, 'en', '选了英文的不跟 Orca'); assert.equal(kept(b), '{"orca":"zh-CN"}')
  assert.ok((await b.ask('lang.set', { language: 'auto' })).ok); assert.deepEqual([(await b.raw()).lang, (await b.raw()).language, b.config().options.language], ['zh', 'auto', undefined]); await b.until('状态栏', () => /^钉钉：/.test(bar(b)))
  for (const bad of ['fr', '', 'EN', 3, null]) { const d = await b.ask('lang.set', { language: bad }); assert.deepEqual([d.ok, d.message], [false, '没有这个选项'], String(bad)) } assert.equal(b.config().options.language, undefined)
  await here(b, 'en-GB'); assert.equal((await b.raw()).lang, 'en'); assert.ok((await b.ask('lang.set', { language: 'zh' })).ok); assert.deepEqual([(await b.raw()).lang, (await b.raw()).language], ['zh', 'zh'])
  assert.ok((await b.ask('wipe.all', { agreed: true })).ok); const z = await b.raw(); assert.deepEqual([z.lang, z.language, kept(b)], ['en', 'auto', '{"orca":"en-GB"}'], '设置回到跟随，Orca 的语言还记着'); await b.end()
})

