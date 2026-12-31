// 界面换成英文以后：dws 照旧用中文跑；它和钉钉的中文报错照样认得出；钉钉的原话、管理员的名字、公司名原样，插件自己的说法是英文。
// 还有信里叫 bot 用 dws 时怎么写（dwsForBot）。
import { assert, test } from 'orca/testing'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { createAi } from '../src/ai'
import { authSays, authText, DENIED, dwsEnv, dwsForBot, errorOf, failure, ownPlace, removeDws, runDws, type Ran } from '../src/dws'
import { DEFAULTS } from '../src/fields'
import { HOME_ENV, homePaths } from '../src/home'
import { createLog } from '../src/log'
import { createLogin, readFailure, readList, readPlace, readWebFailure } from '../src/login'
import type { Login } from '../src/protocol'
import { describe, readAnswer, words, type App, type Scope } from '../src/reach'
import { SKILL } from '../src/skill'
import { inZh, lang, localize, setLang, Told, whyOf } from '../src/text'
import { until } from './box'
import { fakeDws, idOf, ME, PAGE, TWO } from './dws'
import { seen, tmp } from './help'
/** 照英文写成字，和英文界面收到的一样。 */
const en = <T>(x: T) => localize(x, 'en')
/** 这一项测试里界面是英文，完了换回中文，不影响别的测试。 */
const inEnglish = (name: string, fn: () => void | Promise<void>): void => { test(name, async () => { setLang('en'); try { await fn() } finally { setLang('zh') } }) }
const ran = (o: Partial<Ran>): Ran => ({ code: 1, signal: null, out: '', err: '', ms: 5, ...o })
const PAT = 'PAT_MEDIUM_RISK_NO_PERMISSION', pat = (code: string): Partial<Ran> => ({ code: 4, err: `{"success":false,"code":"${code}"}\n` })
const NO = '您暂无 CLI 数据访问权限，请联系管理员开启', BANNER = '⚠️  您暂无 CLI 数据访问权限\n\n   组织主管理员：张三、李四\n   请联系组织主管理员开启后重新登录。\n'

inEnglish('界面是英文，dws 还是用中文跑：环境里写的是 zh，真跑起来收到的也是 zh', async () => {
  assert.equal(lang(), 'en'); assert.equal(dwsEnv('/x/dws', { PATH: '/p' }).DWS_LANG, 'zh'); assert.equal(dwsEnv('/x/dws', { DWS_LANG: 'en', LANG: 'en_US.UTF-8' }).DWS_LANG, 'zh')
  const d = fakeDws({ in: [ME] }), r = await runDws(d.cli, ['profile', 'list', '-f', 'json'], 15000).done; assert.equal(r.code, 0); assert.deepEqual(d.calls(), ['profile list -f json | direct,zh'])
})
inEnglish('登录没成：照 dws 的中文原话认；钉钉的原话和管理员名字原样，插件自己的说法是英文', () => {
  assert.deepEqual(en(readFailure(NO, BANNER)), { status: 'DENIED', admin: '张三、李四', message: NO }) // 公司没开通
  assert.deepEqual(en(readFailure('device authorization failed: 该组织尚未开启CLI数据访问权限', '')), { status: 'LIMITED', admin: '', message: '该组织尚未开启CLI数据访问权限' }) // 公司开了，没给这个人
  assert.deepEqual([readFailure('设备授权码已过期（900 秒），请重试', '').status, readFailure('发送请求失败: dial tcp: lookup x: no such host', '').status], ['EXPIRED', 'OFFLINE'])
  assert.deepEqual(en(readFailure('用户拒绝了授权请求', '')), { status: 'ERROR', admin: '', message: "Sign-in wasn't approved on the phone" })
  assert.equal(en(readFailure('换取 token 失败: MCP token exchange failed: X - 某个原因', '')).message, '换取 token 失败: MCP token exchange failed: X - 某个原因')
  const page = `x\n  ${PAGE}\n`, late = 'dingtalk login failed: context deadline exceeded'
  assert.equal(readWebFailure(late, `${page}\r⏳ 等待管理员审批中 (5s/600s)`).status, 'UNAPPROVED'); assert.deepEqual(en(readWebFailure(late, `${page}⏳ 该组织尚未开启CLI数据访问权限，请在浏览器中提交授权申请...\n`)), { status: 'ERROR', admin: '', message: 'Timed out. Sign in again' })
  assert.equal(en(readWebFailure('授权超时（5分钟），请重试', page)).message, '授权超时（5分钟），请重试'); assert.equal(en(readWebFailure('回调中未收到授权码', page)).message, "Sign-in wasn't approved in the browser"); assert.equal(readWebFailure('该组织尚未开启CLI数据访问权限', page).status, 'LIMITED')
  assert.deepEqual([readPlace('等'), readPlace('请在浏览器中提交授权申请...'), readPlace('请在浏览器中提交授权申请...\r⏳ 等待管理员审批中 (5s/600s)'), readPlace('⏳ 等待管理员审批中\r⏳ 等待提交申请中 (10s/600s)')], ['BROWSER', 'APPLY', 'APPROVING', 'APPLY'])
})
inEnglish('命令没成的原因：dws 的原话原样；插件自己补的（等太久、退出码、缺授权）给人看是英文，日志和照着认的那一份还是中文', () => {
  const said = errorOf(ran({ err: '\n{\n  "error": {\n    "message": "没有这个账号的登录"\n  }\n}\n' })); assert.deepEqual([said.message, said.shown], ['没有这个账号的登录', '没有这个账号的登录'])
  const late = errorOf(ran({ code: null, signal: 'SIGTERM' })); assert.deepEqual([late.message, en(late.shown)], ['等太久了，没有回应', 'Timed out with no response']); const odd = errorOf(ran({ code: 3 })); assert.deepEqual([odd.message, en(odd.shown)], ['退出码 3', 'Exit code 3'])
  const lack = errorOf(ran(pat(PAT))); assert.deepEqual([lack.server, lack.message, en(lack.shown)], [PAT, `钉钉要你先授权（${PAT}）`, `DingTalk needs your authorization first (${PAT})`]); const no = errorOf(ran(pat(DENIED))); assert.deepEqual([no.message, en(no.shown)], [`公司的钉钉不让这样做（${DENIED}）`, `Your company's DingTalk doesn't allow this (${DENIED})`])
  assert.deepEqual([authSays(PAT), authSays(DENIED), inZh(authText(PAT)), inZh(authText(DENIED))], ['DingTalk needs your authorization first', "Your company's DingTalk doesn't allow this", '钉钉要你先授权', '公司的钉钉不让这样做'])
  assert.deepEqual(en(readFailure(late.message, '', late.shown)), { status: 'ERROR', admin: '', message: 'Timed out with no response' }) // 登录命令自己超时了
  const e = failure(ran({ code: 3 })), plain = failure(ran({ err: '换不了' })); assert.ok(e instanceof Told); assert.deepEqual([e.message, en(whyOf(e)), plain instanceof Told, whyOf(plain)], ['退出码 3', 'Exit code 3', false, '换不了'])
})
inEnglish('名单里没给名字的：补的那几个字是英文；公司名、人名原样', () => {
  const p = (x: object) => ({ corpId: 'c1', corpName: '甲公司', userId: 'u1', userName: '小测', status: 'active', isCurrent: true, ...x })
  assert.deepEqual(readList([p({}), p({ userId: 'u2', userName: '小乙', isCurrent: false })], []).all.map((x) => x.label), ['甲公司 (小测)', '甲公司 (小乙)']); const bare = readList([p({ corpName: '', userName: '' })], []).all[0]!; assert.deepEqual([bare.label, bare.name, bare.org], ['Unnamed company', 'No name', ''])
  const odd = readList([p({ userId: '' }), p({ status: 'unavailable' })], []).odd; assert.deepEqual(odd, ['「甲公司」没写是哪个人，用不了', '「甲公司」的登录读不出来'], '这两句只进日志，还是中文')
})
inEnglish('退出、换默认账号、登录没成：结果是英文，公司名和 dws 的原话原样；日志还是中文', async () => {
  const d = fakeDws({ in: [ME, TWO], cur: idOf(ME), noSwitch: true, next: '用户拒绝了授权请求' }), lines: string[] = [], log = createLog((l) => lines.push(l)), got: { now: Login | null } = { now: null }
  const login = createLogin({ options: () => ({ ...DEFAULTS, dwsCli: d.cli }), log, changed: (l) => { got.now = l }, who: () => {}, before: async () => () => {}, browse: async () => false, tool: () => {} }), key = (w: typeof ME): string => login.all().find((x) => x.corpId === w.corp_id)!.key
  try {
    assert.ok(await login.look()); assert.deepEqual(en(await login.prefer('没有的')), { ok: false, message: 'This company is no longer in the sign-in list' })
    assert.deepEqual(en(await login.prefer(key(TWO))), { ok: false, message: "Couldn't switch: 换不了" }); assert.equal(login.stray(), '第二公司'); d.set({ noSwitch: false })
    assert.deepEqual(en(await login.prefer(key(TWO))), { ok: true, message: 'Default account is now "第二公司"' }); assert.equal(login.stray(), '')
    login.start(); const bad = await until('登录没成', () => got.now?.step?.status === 'ERROR' && got.now.step); assert.equal(en(bad).message, "Sign-in wasn't approved on the phone"); assert.equal(seen(bad).message, '手机上没有同意登录')
    d.set({ next: NO, banner: BANNER }); login.start(); const no = await until('没开通', () => got.now?.step?.status === 'DENIED' && got.now.step); assert.deepEqual([en(no).admin, en(no).message], ['张三、李四', NO])
    login.close(); assert.deepEqual(en(await login.leave(key(TWO))), { ok: true, message: 'Signed out of "第二公司"' }); assert.deepEqual(en(await login.leave()), { ok: true, message: 'Signed out of the current DingTalk account' }); assert.deepEqual(en(await login.leave()), { ok: false, message: 'Not signed in' })
    const all = lines.join('\n'); assert.match(all, /默认账号换成「第二公司」失败：.*它说：换不了/); assert.match(all, /归为 ERROR，它说：.*用户拒绝了授权请求/); assert.match(all, /归为 DENIED/); assert.match(all, /要退出「第二公司」：人点的/); assert.ok(!/Signed out|Couldn't|approved/.test(all), '日志里不该有英文的说法')
    assert.ok(d.calls().every((l) => l.endsWith('| direct,zh')), '每一条命令都是用中文跑的')
  } finally { login.stop() }
})
inEnglish('看钉钉里谁能搜到它：中文的回答照样认；写给人看的原因是英文，带着钉钉回的码；日志里那一句还是中文', () => {
  const bad = (o: Partial<Ran>) => { const a = readAnswer(ran(o)); if (a.ok) throw new Error('不该成'); return { ...a, why: en(a.why), zh: inZh(a.why) } }, api = (e: object): Partial<Ran> => ({ out: JSON.stringify({ ok: false, error: e }) })
  assert.equal(bad({ code: null, signal: 'SIGKILL', ms: 15000 }).why, 'DingTalk took too long to respond'); assert.equal(bad({ bad: new Error('spawn ENOENT') }).why, "The sign-in tool can't run"); assert.equal(bad({ code: 0, out: '{"ok":true}' }).why, "Can't understand DingTalk's response")
  assert.equal(bad(api({ type: 'network', message: 'dial tcp 1.2.3.4:443: connection refused' })).why, "Can't connect to DingTalk"); const no = bad(api({ type: 'api', subtype: 'business_error', upstream_code: '450001', message: 'business error: code 450001' })); assert.deepEqual([no.why, no.zh, no.none], ['DingTalk denied access (450001)', '钉钉没让看（450001）', true])
  const lack = bad(pat(PAT)); assert.deepEqual([lack.pat, lack.why], [PAT, 'DingTalk needs your authorization first']); assert.match(lack.said, new RegExp(`失败：缺授权，它说：钉钉要你先授权（${PAT}）`)); assert.deepEqual([bad(pat(DENIED)).pat, bad(pat(DENIED)).why], [DENIED, "Your company's DingTalk doesn't allow this"])
  assert.equal(bad({ err: '{"error":{"message":"发送请求失败: dial tcp: i/o timeout"}}' }).why, "Can't connect to DingTalk"); const other = bad({ err: '{"error":{"message":"没有这个账号的登录","server_error_code":"X1"}}' }); assert.deepEqual([other.why, other.zh], ["Couldn't read it (X1)", '没读成（X1）']); assert.match(other.said, /它说：没有这个账号的登录/)
})
test('谁能搜到它，写成一行字：英文和中文各一份，公司名原样', () => {
  const app = (scope: Partial<Scope>, released = true): App => ({ key: 'k', corpId: 'c', userId: 'me', appId: 'a', released, scope: { all: false, hidden: false, users: [], depts: [], roles: [], groups: [], except: false, ...scope } }), value = (a: App): string => en(words(a).value)
  assert.deepEqual([value(app({ all: true })), value(app({ all: true, except: true })), value(app({ users: ['me'] })), value(app({ users: ['a'] })), value(app({})), value(app({ all: true }, false)), value(app({ all: true, hidden: true }))], ['Whole company', 'Whole company, with some exceptions', 'Only you', '1 person', 'Not opened to anyone else yet', 'Not published yet', "Others can't find it (hidden in DingTalk)"])
  const some = app({ users: ['a', 'b', 'me'], depts: ['d'], roles: ['r', 's'], groups: ['g'] }); assert.deepEqual([value(some), seen(words(some).value)], ['3 people, 1 department, 2 roles, 1 dynamic group', '3 人、1 个部门、2 个角色、1 个动态组'])
  assert.deepEqual(en(describe(undefined, true, false)), { busy: true, value: 'Reading…', note: '' }); assert.deepEqual(en(describe(undefined, false, false)), { busy: false, value: 'Not checked yet', note: 'Click "Refresh" to check' }); assert.deepEqual(en(describe({ at: 'lost' }, false, true)), { busy: false, value: 'Not found', note: "Your sign-in can't find this robot's app" })
  const a = readAnswer(ran({ out: JSON.stringify({ error: { type: 'api', subtype: 'x', upstream_code: 40000, message: 'business error' } }) })); if (a.ok) throw new Error('不该成')
  const failed = describe({ at: 'failed', why: a.why, org: '第二公司' }, false, true); assert.deepEqual([en(failed), seen(failed)], [{ busy: false, value: "Can't read", note: '第二公司: DingTalk denied access (40000)' }, { busy: false, value: '读不到', note: '「第二公司」钉钉没让看（40000）' }]); assert.equal(en(describe({ at: 'failed', why: a.why, org: '第二公司' }, false, false)).note, 'DingTalk denied access (40000)')
  assert.deepEqual(en(describe({ at: 'app', app: app({ all: true }), org: '第二公司' }, false, true)), { busy: false, value: '第二公司: Whole company', note: '' }); assert.equal(en(describe({ at: 'app', app: some, org: '' }, false, true)).note, 'To let more colleagues find it, ask your company admin to open it up in DingTalk')
  assert.equal(en(describe({ at: 'app', app: app({ all: true }, false), org: '' }, false, false)).note, 'Ask your company admin to publish it and open it up in DingTalk'); assert.equal(en(describe({ at: 'app', app: app({ hidden: true }), org: '' }, false, false)).note, 'Ask your company admin to check its visibility settings in DingTalk')
})
test('AI 技能没放成、dws 没删掉：原因两种语言都写得出，路径和系统的原话原样', async () => {
  const root = tmp(), h = { ...homePaths({ [HOME_ENV]: root }) }, src = path.join(tmp(), '没有的技能'), ai = createAi({ log: createLog(() => {}), src, cli: () => null, changed: () => {} }); writeFileSync(h.ai, '{"install": true}')
  try {
    await ai.open(h); const t = ai.troubles(); assert.deepEqual(en(t).map((x) => [x.source, x.badge, x.msg]), [['AI skill', 'Not installed', `${SKILL}: The plugin is missing this skill's files`]]); assert.deepEqual(seen(t).map((x) => [x.source, x.badge, x.msg]), [['AI 技能', '没放成', `${SKILL}：插件里少了这个技能的文件`]])
    const bad = await ai.set(true); assert.deepEqual([en(bad), seen(bad), en(ai.view().bad)], [`${SKILL}: The plugin is missing this skill's files`, `${SKILL}：插件里少了这个技能的文件`, [{ path: SKILL, why: "The plugin is missing this skill's files" }]])
    writeFileSync(h.ai, '{"install": "yes"}'); await ai.sync(); assert.deepEqual(en(ai.troubles()).map((x) => x.msg), ["Can't read the file that records the AI skill choice (ai-skill.json). Treating it as not installed for now"]); assert.equal(await ai.set(false), '', '都弄成了是空的')
  } finally { ai.stop() }
  const gone = path.join(tmp(), 'dws'), why = removeDws(gone, createLog(() => {})); assert.deepEqual([en(why), seen(why)], [`${gone} (ENOENT)`, `${gone}（ENOENT）`])
})
test('信里叫 bot 用 dws 怎么写：插件下载的那份和设置里另指的写完整位置，带空格的包上引号；PATH 里的、还没有的，写 dws', () => {
  const old = process.env[HOME_ENV]
  try {
    process.env[HOME_ENV] = path.join(tmp(), 'home'); const mine = ownPlace(); assert.ok(!/\s/.test(mine), mine); assert.equal(dwsForBot(mine), mine) // 插件下载的位置
    process.env[HOME_ENV] = path.join(tmp(), 'my home'); const spaced = ownPlace(); assert.equal(dwsForBot(spaced), `"${spaced}"`); assert.equal(dwsForBot(mine), 'dws', '换了文件夹以后，原来那个位置不再是插件的')
    assert.equal(dwsForBot('/usr/local/bin/dws'), 'dws'); assert.equal(dwsForBot(null), 'dws'); assert.equal(dwsForBot(null, '/opt/tools/dws'), 'dws', '设置里指了但用不了，也就是还没有')
    assert.equal(dwsForBot('/opt/tools/dws', '/opt/tools/dws'), '/opt/tools/dws'); assert.equal(dwsForBot('/opt/my tools/dws', '/opt/my tools/dws'), '"/opt/my tools/dws"')
  } finally { if (old === undefined) delete process.env[HOME_ENV]; else process.env[HOME_ENV] = old }
})
