// 钉钉里谁能搜到机器人：找它的应用、读范围、写成一行字；不是全公司的写一句该找谁；只读，不落盘，编号不进日志。
import { assert, test as plain } from 'orca/testing'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Binding } from '../src/config'
import { createLog } from '../src/log'
import type { Entry } from '../src/login'
import type { Reach as Raw, Shown, State as RawState } from '../src/protocol'
import { createReach, describe, readAnswer, readScope, words } from '../src/reach'
import { B, box, quiet, test, until } from './box'
import { fakeDws, idOf, ME, OTHER, TWO, type App, type Plan } from './dws'
import { dwsEnv, mergeEnv } from '../src/dws'
import { noBrowser } from '../src/open'
import { CLIENT, OPENED, seen, tmp } from './help'
/** 照中文写成字以后的样子，和界面收到的一样。 */
type Reach = Shown<Raw>; type State = Shown<RawState>
type Who = typeof ME
const entry = (w: Who, o: Partial<Entry> = {}): Entry => ({ key: idOf(w), corpId: w.corp_id, userId: w.user_id, name: w.user_name, org: w.corp_name, label: w.corp_name, current: w === ME, state: 'ok', until: 0, since: 0, ...o } as Entry)
const bind = (o: object = {}, robot: object = {}): Binding => { const b = B('x1', CLIENT, 'b1', o); return { ...b, robot: { ...b.robot, ...robot } } as unknown as Binding }
/** 只有「读范围」这一块，用假的 dws。 */
function lone(plan: Plan, all: Entry[] = [entry(ME)], o: { wait?: number; cli?: string | null; marks?: string[]; dir?: string } = {}) {
  const dir = o.dir ?? tmp(), file = path.join(dir, 'reach.json'); if (o.marks) writeFileSync(file, JSON.stringify({ ok: o.marks }))
  const d = fakeDws({ in: [ME, TWO], ...plan }), lines: string[] = [], log = createLog((l) => lines.push(l)), who = { all }; let n = 0
  const r = createReach({ log, cli: () => (o.cli === undefined ? d.cli : o.cli), all: () => who.all, changed: () => { n++ }, wait: o.wait ?? 8000, file: () => file, shield: () => path.join(dir, 'no-browser') })
  const view = (b: Binding): Reach | null => seen(r.view(b)), see = async (b = bind(), asked = true): Promise<Reach> => { await r.read([b], '测试', asked); return view(b)! }
  return { d, r, who, see, view, dir, marks: (): string[] => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { ok: string[] }).ok : []), logs: () => lines.join('\n'), changes: () => n, steps: () => d.calls().filter((l) => l.startsWith('dev ')).map((l) => l.split(' ').slice(1, 4).join(' ').replace(/ --.*/, '')) }
}
const ALL = { allVisible: true }, HERE = (a: App = {}): Plan => ({ apps: { [ME.corp_id]: a } }), SECRETS = [CLIENT, 'never-log', ME.user_id, 'dept-1'], clean = (t: string): void => { for (const x of SECRETS) assert.ok(!t.includes(x), `日志里有 ${x}`) }
const FIX = '要让更多同事搜到，请公司管理员在钉钉里放开', PUBLISH = '请公司管理员在钉钉里发布并放开', HIDDEN = '请公司管理员在钉钉里看它的可见范围设置', brief = (r: Reach) => [r.value, r.note]

plain('各种范围各写各的：全公司、只有你、几人几个部门、没放开、没发布、隐藏；不是全公司的下面有一句该找谁', async () => {
  const cases: [string, App, string, boolean][] = [
    ['全公司', { scope: ALL }, '全公司', false], ['个别人除外', { scope: { ...ALL, invisibleUserScopes: 'x' } }, '全公司，个别人除外', false], ['只有你', { scope: { userIds: [ME.user_id] } }, '只有你', true], ['一个别人', { scope: { userIds: ['someone'] } }, '1 人', true],
    ['部分人', { scope: { userIds: ['a', 'b', ME.user_id], departmentIds: ['dept-1'] } }, '3 人、1 个部门', true], ['四类都有', { scope: { userIds: ['a'], departmentIds: ['dept-1', 'd2'], roleIds: ['r'], dynamicGroupCodes: ['g'] } }, '1 人、2 个部门、1 个角色、1 个动态组', true],
    ['刚扫码新建的', {}, '只有你', true], ['没放开', { scope: { userIds: [] } }, '还没放开给别人', true], ['没发布', { scope: ALL, versions: ['INIT'] }, '还没发布', true], ['一个版本都没有', { scope: ALL, versions: [] }, '还没发布', true], ['隐藏', { scope: { ...ALL, hidden: true } }, '别人搜不到（钉钉里设了隐藏）', true]
  ]
  await Promise.all(cases.map(async ([name, app, value, note]) => { const x = lone(HERE(app)); assert.deepEqual(brief(await x.see()), [value, !note ? '' : value === '还没发布' ? PUBLISH : name === '隐藏' ? HIDDEN : FIX], name); assert.deepEqual(x.steps(), ['app get', 'app scope get', 'app version list'], name); clean(x.logs()); assert.ok(x.d.calls().filter((l) => l.startsWith('dev ')).every((l) => l.includes(`--profile ${idOf(ME)} --format json`))); if (name === '隐藏') assert.match(x.logs(), /隐藏 是（什么意思还没实测过）/) }))
})
plain('找是哪一家的：一家找到；两家都找到就不猜；哪家都没有；回的不是这个机器人、没写是哪个机器人，都不算', async () => {
  const two = [entry(ME), entry(TWO)], app = { scope: ALL }, cases: [string, Record<string, App>, unknown[]][] = [
    ['第二家', { [TWO.corp_id]: app }, ['「第二公司」全公司', '']], ['两家都有', { [ME.corp_id]: app, [TWO.corp_id]: app }, ['读不到', '不止一家公司查到了它，分不清是哪家的']],
    ['都没有', {}, ['查不到', '用你的登录查不到这个机器人的应用']], ['450001 也是没有', { [ME.corp_id]: { getBad: '450001' } }, ['查不到', '用你的登录查不到这个机器人的应用']],
    ['不相等', { [ME.corp_id]: { ...app, appKey: 'other-never-log' } }, ['查不到', '用你的登录查不到这个机器人的应用']], ['没有 appKey', { [ME.corp_id]: { ...app, appKey: null } }, ['查不到', '用你的登录查不到这个机器人的应用']]
  ]
  await Promise.all(cases.map(async ([name, apps, want]) => { const x = lone({ apps }, two); assert.deepEqual(brief(await x.see()), want, name); assert.equal(x.steps().filter((s) => s === 'app get').length, 2, name); assert.match(x.logs(), /找「小甲」的机器人是哪家的：「假公司」.+；「第二公司」.+。/); clean(x.logs()) }))
  const x = lone({}, two); await x.see(); assert.match(x.logs(), /「假公司」\S+ dev app get，\d+ms，退出码 1，人点的，[^，]+(，[^，]+)?，失败：type=api subtype=business_error upstream_code=40000 message=business error: code 40000/); assert.match(x.logs(), /哪家都没有/)
})
plain('存着是哪家的：只查那一家；那家没登录着、过期了，照实说', async () => {
  const two = [entry(ME), entry(TWO)], apps = { [ME.corp_id]: { scope: ALL }, [TWO.corp_id]: { scope: ALL } }, x = lone({ apps }, two); assert.equal((await x.see(bind({}, { corpId: TWO.corp_id }))).value, '「第二公司」全公司'); assert.ok(x.d.calls().filter((l) => l.startsWith('dev ')).every((l) => l.includes(idOf(TWO))))
  const no = lone({ apps }, two); assert.deepEqual(brief(await no.see(bind({}, { corpId: 'corp-else' }))), ['读不到', '机器人那家公司没有登录着']); assert.deepEqual(no.steps(), [])
  const old = lone({ apps }, [entry(ME), entry(TWO, { state: 'expired' })]); assert.deepEqual(brief(await old.see(bind({}, { corpId: TWO.corp_id }))), ['读不到', '「第二公司」登录过期了'])
  const half = lone({}, [entry(ME), entry(TWO, { state: 'expired' })]); assert.equal((await half.see()).value, '读不到', '有一家没问成，就不说查不到')
})
plain('同一家登录着两个人：看到的是同一个应用，不算两家', async () => {
  const x = lone({ in: [ME, OTHER], ...HERE({ scope: ALL }) }, [entry(ME), entry(OTHER)]); assert.equal((await x.see()).value, '「假公司」全公司')
})
plain('读不到：写原因，带上钉钉回的码；超时、不是 JSON、没装、没登录各说各的，日志里分得清', async () => {
  const cases: [string, App, string, RegExp][] = [
    ['40000', { scopeBad: '40000' }, '钉钉没让看（40000）', /dev app scope get，\d+ms，退出码 1，人点的，[^，]+(，开不了网页)?，失败：type=api subtype=business_error upstream_code=40000/], ['450001', { scopeBad: '450001' }, '钉钉没让看（450001）', /upstream_code=450001 message=business error: code 450001/],
    ['版本读不出', { versionBad: '50000' }, '钉钉没让看（50000）', /dev app version list.+upstream_code=50000/], ['超时', { scopeBad: 'hang' }, '等太久了，钉钉没有回应', /dev app scope get.+超时：等了 \d+ms/], ['找的时候超时', { getBad: 'hang' }, '等太久了，钉钉没有回应', /dev app get.+超时：等了 \d+ms/],
    ['不是 JSON', { scopeBad: 'html' }, '钉钉回的内容看不懂', /dev app scope get，\d+ms，退出码 0，人点的，[^，]+(，开不了网页)?，失败：输出不是 JSON/], ['缺键', { scope: { userIds: '' } }, '钉钉回的内容看不懂', /没读成，「假公司」钉钉回的内容看不懂/], ['别的错', { getBad: { type: 'internal', subtype: 'x', upstream_code: '7', message: `坏在 ${CLIENT}` } }, '钉钉没让看（7）', /type=internal subtype=x upstream_code=7 message=坏在 \*\*\*/],
    ['没读全', { versions: ['INIT'], more: true }, '版本太多，没读全', /没读成/]
  ]
  await Promise.all(cases.map(async ([name, app, note, line]) => { const x = lone(HERE(app), undefined, { wait: /超时/.test(name) ? 2500 : 8000 }), r = await x.see(); assert.deepEqual(brief(r), ['读不到', note], name); assert.match(x.logs(), line, name); clean(x.logs()) }))
  assert.deepEqual(brief(await lone({}, undefined, { cli: null }).see()), ['读不到', '这台电脑上还没有登录工具']); assert.deepEqual(brief(await lone({}, []).see()), ['读不到', '还没有登录钉钉']); assert.equal((await lone({}, undefined, { cli: '/没有/dws' }).see()).note, '登录工具运行不了')
  const two = lone(HERE({ scopeBad: '450001' }), [entry(ME), entry(TWO)]); assert.equal((await two.see()).note, '「假公司」钉钉没让看（450001）')
})
plain('看回答：建连失败和等到时间了，说法不一样；出错写在出错输出里的也认', () => {
  const ran = (o: object) => ({ code: 1, signal: null, out: '', err: '', ms: 5, ...o }) as never, bad = (o: object) => { const a = readAnswer(ran(o)); if (a.ok) throw new Error('不该成'); return seen(a) }
  assert.equal(bad({ code: null, signal: 'SIGKILL', ms: 15000 }).why, '等太久了，钉钉没有回应'); assert.equal(bad({ out: JSON.stringify({ error: { type: 'network', message: 'dial tcp 1.2.3.4:443: connection refused' } }) }).why, '连不上钉钉'); assert.equal(bad({ out: JSON.stringify({ error: { type: 'network', message: 'dial tcp: connection refused' } }) }).none, false)
  assert.equal(bad({ code: 0, out: '{"ok":true}' }).why, '钉钉回的内容看不懂'); assert.match(bad({ err: '{"error":{"message":"没有这个账号的登录"}}' }).said, /没有这个账号的登录/)
  assert.equal(readScope({ allVisible: 'true', hidden: false, userIds: [], departmentIds: [], roleIds: [], dynamicGroupCodes: [] }), null)
})
plain('结果只在换了情况时作废：退出那家、换了机器人；同时点几次只读一遍；停了就不再问', async () => {
  const x = lone(HERE({ scope: ALL })), b = bind(); assert.equal(x.view(b)!.value, '还没读'); const p = x.r.read([b], '一', true); assert.deepEqual([x.view(b)!.busy, x.view(b)!.value, x.view(b)!.note], [true, '正在读取…', '']); await Promise.all([p, x.r.read([b], '二', true)]); assert.equal(x.steps().length, 3); assert.ok(x.changes() >= 2)
  x.who.all = [entry(ME), entry(TWO)]; assert.equal(x.view(b)!.value, '「假公司」全公司', '多登录一家不碍事'); x.who.all = [entry(TWO)]; assert.equal(x.view(b)!.value, '还没读'); x.who.all = [entry(ME)]; assert.equal(x.view(bind({}, { clientId: 'new' }))!.value, '还没读'); assert.equal(x.view({ ...b, robot: null } as never), null)
  x.r.stop(); await x.r.read([b], '停了以后', true); assert.equal(x.steps().length, 3); assert.equal(describe(x.r.got(b), true, false).busy, true); const g = x.r.got(b); assert.ok(g?.at === 'app' && words(g.app).whole)
})
const PAT = 'PAT_MEDIUM_RISK_NO_PERMISSION', DENIED = 'PAT_ORG_POLICY_DENIED', LOGIN = '钉钉要你先授权：请在打开的网页里授权，好了再点「刷新」', opens = (): number => (existsSync(OPENED) ? readFileSync(OPENED, 'utf8').split('\n').filter((l) => l.includes('/pat?')).length : 0)
/** 让测试里的「电脑」有屏幕。 */
async function onScreen(fn: () => Promise<void>): Promise<void> { const had = process.env.DISPLAY; process.env.DISPLAY = ':5'; try { await fn() } finally { if (had === undefined) delete process.env.DISPLAY; else process.env.DISPLAY = had } }
plain('没有记号：自动的一条命令都不跑，写「还没读」，日志只说一次；人点了才读，读成了记下来，下次自动读', () => onScreen(async () => {
  const x = lone(HERE({ scope: ALL })); for (let i = 0; i < 3; i++) assert.deepEqual(brief(await x.see(bind(), false)), ['还没读', '点「刷新」看一次']); assert.deepEqual(x.d.calls(), []); assert.equal(x.logs().split('没有去读').length, 2); assert.ok(x.logs().includes('自动的，没有去读'))
  assert.equal((await x.see()).value, '全公司'); assert.deepEqual(x.marks(), [idOf(ME)]); assert.match(x.logs(), /dev app get，\d+ms，退出码 0，人点的，带屏幕，成功/)
  const y = lone(HERE({ scope: ALL }), undefined, { dir: x.dir }); assert.equal((await y.see(bind(), false)).value, '全公司'); assert.match(y.logs(), /dev app get，\d+ms，退出码 0，自动的，不带屏幕，挡着不开网页，成功/); clean(x.logs() + y.logs())
  const bad = tmp(); writeFileSync(path.join(bad, 'reach.json'), '坏的'); const z = lone(HERE(), undefined, { dir: bad }); assert.equal((await z.see(bind(), false)).value, '还没读'); assert.match(z.logs(), /这份记录读不出来/)
}))
plain('缺授权：自动的开不了网页，去掉记号，等人点；人点的才开一次，写着去授权；公司不让的照实说，不开', () => onScreen(async () => {
  for (const step of ['getBad', 'scopeBad', 'versionBad']) { const x = lone(HERE({ [step]: PAT }), undefined, { marks: [idOf(ME)] }), n = opens(); assert.deepEqual(brief(await x.see(bind(), false)), ['还没读', '点「刷新」看一次'], step); assert.deepEqual([opens() - n, x.d.asked(), x.marks()], [0, [''], []], step); await x.see(bind(), false); assert.equal(x.d.asked().length, 1, '没记号了，不再自己去')
    assert.deepEqual(brief(await x.see()), ['读不到', LOGIN], step); assert.deepEqual([opens() - n, x.d.asked()], [1, ['', ':5']], step); assert.match(x.logs(), new RegExp(PAT)); clean(x.logs()); x.d.set(HERE({ scope: ALL })); assert.equal((await x.see()).value, '全公司'); assert.deepEqual(x.marks(), [idOf(ME)]) }
  const n = opens(), no = lone(HERE({ getBad: DENIED }), undefined, { marks: [idOf(ME)] }); assert.deepEqual(brief(await no.see(bind(), false)), ['读不到', '公司的钉钉不让这样做']); assert.deepEqual(no.marks(), []); assert.deepEqual(brief(await no.see()), ['读不到', '公司的钉钉不让这样做']); assert.equal(opens(), n)
}))
plain('登录着几家：自动的只问有记号的；人点的先挡着问，在别家找到就不为这一家开网页，都没找到才开一次', () => onScreen(async () => {
  const two = [entry(ME), entry(TWO)], x = lone({ apps: { [ME.corp_id]: { getBad: PAT }, [TWO.corp_id]: { scope: ALL } } }, two, { marks: [idOf(TWO)] }), n = opens(); assert.equal((await x.see(bind(), false)).value, '「第二公司」全公司'); assert.ok(x.d.calls().filter((l) => l.startsWith('dev ')).every((l) => l.includes(idOf(TWO)))); assert.equal((await x.see()).value, '「第二公司」全公司'); assert.equal(opens(), n)
  const y = lone({ apps: { [ME.corp_id]: { getBad: PAT }, [TWO.corp_id]: { getBad: PAT } } }, two, { marks: [idOf(TWO)] }); assert.equal((await y.see()).note, `「假公司」${LOGIN}`); assert.equal(opens(), n + 1)
  const z = lone({}, two, { marks: [idOf(TWO)] }); assert.equal((await z.see(bind(), false)).value, '还没读', '有一家没问，不说查不到'); assert.equal((await z.see()).value, '查不到'); assert.deepEqual(z.marks().sort(), [idOf(ME), idOf(TWO)].sort()); assert.equal((await z.see(bind(), false)).value, '查不到')
}))
plain('自动的正在读，人又点了：接着再读一遍，算人点的', () => onScreen(async () => {
  const x = lone(HERE({ getBad: PAT }), undefined, { marks: [idOf(ME)] }), b = bind(), n = opens(); await Promise.all([x.r.read([b], '自动', false), x.r.read([b], '点了', true)]); assert.equal(x.view(b)!.note, LOGIN); assert.deepEqual([opens() - n, x.d.asked()], [1, ['', ':5']])
}))
plain('挡网页的办法：Linux、macOS 前面放什么都不做的同名程序，Windows 只留空文件夹、直接开原生程序；挡不住就说挡不住', () => {
  const said: string[] = [], log = createLog((l) => said.push(l)), dir = path.join(tmp(), 'no'), q = noBrowser('/x/dws', dir, log, false)!; assert.equal(q.env.PATH!.split(path.delimiter)[0], dir); for (const n of ['open', 'xdg-open']) assert.equal(readFileSync(path.join(dir, n), 'utf8'), '#!/bin/sh\nexit 0\n'); assert.ok('DISPLAY' in q.env && q.env.DISPLAY === undefined)
  const win = path.join(tmp(), 'no'); assert.deepEqual([noBrowser('C:\\x\\dws.exe', win, log, true)!.env.PATH, noBrowser('C:\\x\\dws.exe', win, log, true)!.cli], [win, 'C:\\x\\dws.exe']); assert.equal(noBrowser('C:\\x\\dws.cmd', win, log, true), null); assert.equal(noBrowser('C:\\x\\dws.exe', dir, log, true), null); const f = path.join(tmp(), 'f'); writeFileSync(f, ''); assert.equal(noBrowser('/x/dws', f, log, false), null); assert.equal(said.filter((l) => l.includes('挡不住 dws 自己开网页')).length, 3); assert.ok(!existsSync(path.join(win, 'open')))
})
plain('给 dws 的环境里只有一个 PATH：原来写成 Path 的认得，两种都有的也只留一个；挡网页时就是那个空文件夹', () => {
  const keys = (e: NodeJS.ProcessEnv) => Object.keys(e).filter((k) => k.toUpperCase() === 'PATH'), D = path.delimiter, cli = path.join('/x', 'dws'), box = path.join(tmp(), 'no'), more = noBrowser('C:\\x\\dws.exe', box, createLog(() => {}), true)!.env
  for (const [from, real] of [[{ Path: '/real', A: '1' }, '/real'], [{ Path: '/other', PATH: '/real', A: '1' }, '/real'], [{ PATH: '/real', Path: '/other', A: '1' }, '/real']] as const) {
    const e = dwsEnv(cli, from); assert.deepEqual([keys(e), e.PATH, e.A], [['PATH'], `/x${D}${real}`, '1'])
    for (const base of [e, from]) { const m = mergeEnv(base, more); assert.deepEqual([keys(m), m.PATH, m.A], [['PATH'], box, '1']); assert.ok('DISPLAY' in m && m.DISPLAY === undefined) }
    assert.deepEqual([keys(mergeEnv(e, { Path: '/mine' })), mergeEnv(e, { Path: '/mine' }).PATH, mergeEnv(e, { B: '2' }).PATH, mergeEnv(from).PATH], [['PATH'], '/mine', e.PATH, real])
  }
  assert.deepEqual([keys(dwsEnv(cli, {})), dwsEnv(cli, {}).PATH], [['PATH'], '/x'])
})
const reachOf = (s: State): Reach => s.rows[0]!.connection!.reach!
test('插件：没读成过，启动和打开设置都不去读；点刷新才读；以后启动自己读；没放开不算问题；编号不给界面、不进日志', async () => {
  const d = fakeDws({ in: [ME], ...HERE({ scope: { userIds: ['someone-never-log', ME.user_id], departmentIds: ['dept-1'] } }) }), b = await box({ bindings: [B('x1', CLIENT, 'b1', {})], options: { dwsCli: d.cli } }), gets = () => d.calls().filter((l) => l.startsWith('dev app get')).length, state = async (): Promise<State> => seen(await b.state()), is = (v: string) => until(v, async () => { const s = await state(), r = s.rows[0]?.connection?.reach; return r?.value === v && !r.busy && s })
  await until('认出是谁', async () => (await b.state()).login.who); assert.ok((await b.ask('reach.read', {})).ok); await until('说了没读', () => b.logs().includes('怕弹出授权网页')); await quiet(500); assert.equal(gets(), 0); assert.equal(reachOf(await state()).value, '还没读')
  assert.ok((await b.ask('reach.read', { id: 'x1' })).ok); const s = await is('2 人、1 个部门'); assert.deepEqual([reachOf(s).note, gets()], [FIX, 1]); const calm = (x: State) => { assert.ok(!x.issues.some((i) => /搜到|放开/.test(i.badge + i.msg)), JSON.stringify(x.issues)); assert.ok(!/要看看|放开/.test(x.overall.text + x.overall.tip), x.overall.tip) }; calm(s)
  await b.stop(); await b.start(); await is('2 人、1 个部门'); assert.equal(gets(), 2, '读成过，启动自己读'); assert.match(b.logs(), /插件刚启动（自动的），1 个/)
  await quiet(700); assert.equal(gets(), 2, '不定时读'); d.set(HERE({ scope: ALL })); assert.ok((await b.ask('reach.read', { id: 'x1' })).ok); const t = await is('全公司'); assert.equal(gets(), 3); calm(t)
  d.set(HERE({ scopeBad: '450001' })); assert.ok((await b.ask('reach.read', {})).ok); const u = await is('读不到'); assert.equal(reachOf(u).note, '钉钉没让看（450001）'); calm(u); assert.equal((await b.ask('reach.read', { id: '没有' })).ok, false)
  assert.match(b.logs(), /点了刷新（人点的），1 个/); assert.match(b.logs(), /打开了设置（自动的），1 个/); clean(b.logs().replaceAll(ME.user_id, '')); for (const x of ['app-never-log', 'someone-never-log', 'dept-1']) for (const t2 of [b.logs(), JSON.stringify(await b.state()), JSON.stringify(await state()), JSON.stringify(b.config())]) assert.ok(!t2.includes(x), x)
  assert.deepEqual(Object.keys(b.config().bindings[0].robot).sort(), ['clientId', 'name'], '旧的连接不补公司'); assert.ok(existsSync(path.join(b.root, 'reach.json'))); assert.ok((await b.ask('wipe.all', { agreed: true })).ok); assert.ok(!existsSync(path.join(b.root, 'reach.json')) && !existsSync(path.join(b.root, 'no-browser'))); await b.close()
})
test('改发文件的设置、往名单里加人：不去读', async () => {
  const d = fakeDws({ in: [ME], ...HERE({}) }), b = await box({ options: { dwsCli: d.cli } }), gets = () => d.calls().filter((l) => l.startsWith('dev app get')).length; await until('认出是谁', async () => (await b.state()).login.who); b.push('在吗', { senderStaffId: 's-yi', senderNick: '乙' }); const p = await until('来过', async () => (await b.live())?.strangers[0])
  assert.ok((await b.ask('person.add', { id: 'x1', key: p.key })).ok); assert.ok((await b.ask('connection.save', { id: 'x1', files: 'owner' })).ok); await quiet(500); assert.equal(gets(), 0); await b.close()
})
plain('代码里只有读：没有 --yes，没有会改钉钉那边的命令', () => {
  const src = path.join(import.meta.dirname, '../src/reach.ts'), t = readFileSync(src, 'utf8'); assert.ok(!t.includes('--yes') && !t.includes('precheck')); assert.deepEqual([...t.matchAll(/read\('(\w+)', '(\w+)'/g)].map((m) => `${m[1]} ${m[2]}`), ['scope get', 'version list'])
})
