// 英文界面画出来的样子：主要几屏没有残留的中文，关键的词对得上，别人起的中文名字原样留着；语言那一行在「其他设置」最上面；同一份情况换了语言，画出来的字跟着换。
import { readFileSync } from 'node:fs'
import { assert, test as base } from 'orca/testing'
import { NO_AI as RAW_NO_AI } from '../src/ai'
import { NOTHING as RAW_NOTHING } from '../src/events'
import { DEFAULTS, FIELDS } from '../src/fields'
import type * as Raw from '../src/protocol'
import { qrPath } from '../src/qr'
import { localize, setLang } from '../src/text'
import { EVENTS, forColleague, leaveAsk, modeOf, MODES, stopped } from '../src/ui/common.js'
import { bare, panel } from '../src/ui/panel-view.js'
import { gone, page, wipeAsk } from '../src/ui/web-view.js'
import { SCAN_URL } from './help'
type Shown<T> = Raw.Shown<T>
type Health = Shown<Raw.Connection>['health']; type BotRow = Shown<Raw.BotRow>; type Company = Shown<Raw.Company>; type Connection = Shown<Raw.Connection>; type Scan = Shown<Raw.Scan>; type State = Shown<Raw.State>; type Traffic = Shown<Raw.Traffic>; type Issue = State['issues'][number]
/** 照英文写成字，和英文界面收到以后一样。 */
const en = <T>(x: T) => localize(x, 'en')
/** 这一项里界面是英文，完了换回中文，不影响别的测试。 */
const test = (name: string, fn: () => void) => base(name, () => { setLang('en'); try { fn() } finally { setLang('zh') } })
// 别人起的名字（bot、机器人、公司、人）故意全用中文：英文界面里要原样留着。后台给的状态和原因在这里直接写英文，和界面收到以后一样。
const NAMES = ['小甲助手', '小甲', '小乙', '小测', '甲公司', '乙公司', '陈一']
/** 英文那份里允许带中文的几处：语言那一行两种语言都写，复制给管理员的话里带着钉钉后台那个开关的中文名。 */
const ALLOWED = ['语言 / Language', '跟随 Orca / Follow Orca', '>中文<', 'CLI 数据访问权限']
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/
/** 去掉名字里用到的字和允许的那几处以后，还剩哪一段中文。没有就是空的。 */
const left = (t: string): string => { let s = t; for (const a of ALLOWED) s = s.split(a).join(''); const mine = new Set(NAMES.join('')); s = [...s].filter((c) => !mine.has(c)).join(''); const at = s.search(CJK); return at < 0 ? '' : s.slice(Math.max(0, at - 40), at + 40) }
const clean = (t: string, where: string) => assert.equal(left(t), '', `${where}：英文界面里还有中文`)
const has = (t: string, ...w: string[]) => { for (const x of w) assert.ok(t.includes(x), `少了：${x}`) }, not = (t: string, ...w: string[]) => { for (const x of w) assert.ok(!t.includes(x), `多了：${x}`) }
const NOTHING = en(RAW_NOTHING), NO_AI = en(RAW_NO_AI), NOW = Date.now()
const H = (o: Partial<Health> = {}): Health => ({ tone: 'success', word: 'Connected', detail: 'Sending and receiving normally', how: '', act: '', ...o }), LOST = H({ tone: 'danger', word: 'Reconnect', detail: 'The robot was deleted or reset in DingTalk', act: 'reconnect' })
const T = (o: Partial<Traffic> = {}): Traffic => ({ since: NOW - 3600000, lastAt: NOW - 420000, downSince: 0, downTimes: 0, downSeconds: 0, waiting: 0, waitingSince: 0, trouble: null, code: null, strangers: [], ...o })
const C = (o: Partial<Connection> = {}): Connection => ({ id: 'x1', robotName: '小甲助手', named: true, robotId: 'robot-id-full', health: H(), ownerName: '小测', files: 'list', list: [{ id: 'u1', name: '陈一' }] as never, live: T(), reach: null, ...o })
const R = (o: Partial<BotRow> = {}): BotRow => ({ botId: 'b1', botName: '小甲', paused: false, gone: false, foundAt: 0, connection: null, ...o }), LINKED = R({ connection: C() }), TWO = [LINKED, R({ botId: 'b2', botName: '小乙' })]
const WHO = { name: '小测', org: '甲公司' }, IN = { checked: true, who: WHO, all: [], step: null }
const S = (o: Partial<State> = {}): State => ({ checking: false, checkedAt: 1, overall: { text: '', tone: 'warning', tip: '' }, problems: [], canKeep: true, rows: TWO, scan: null, view: { at: 'list' }, login: IN, issues: [], companies: [], events: NOTHING, mode: 'off', modeBot: null, modeLast: '', halt: null, personal: '', spare: [], ai: NO_AI, tool: { mine: null, old: null, ask: false }, options: { ...DEFAULTS }, root: '/r', version: '9.8.7', lang: 'en', language: 'auto', ...o })
const SCAN = (o: Partial<Scan> = {}): Scan => ({ n: 1, botId: 'b2', botName: '小乙', status: 'WAITING', qr: qrPath(SCAN_URL), expiresAt: NOW + 600000, message: '', note: '', ...o })
const I = (o: Partial<Issue> = {}): Issue => ({ key: 'k', source: '小甲', level: 'danger', badge: 'Reconnect', msg: 'The robot was deleted or reset in DingTalk', act: 'reconnect', botId: 'b1', id: 'x1', at: NOW - 60000, endAt: 0, ...o })
const K = (key: string, org: string, o: Partial<Company> = {}): Company => ({ key, org, name: '小测', current: false, expired: false, until: 0, watch: true, quiet: false, state: 'on', why: '', act: '', events: NOTHING.map((e) => ({ ...e, on: true, status: 'on' })), ...o })
const L2 = { ...IN, all: [{ key: 'c1:u1' }, { key: 'c2:u2' }] as never }, M2 = (o: Partial<Company> = {}): Partial<State> => ({ login: L2, companies: [K('c1:u1', '甲公司', { current: true }), K('c2:u2', '乙公司', o)] })
const COPILOT: Partial<State> = { mode: 'copilot', modeBot: { id: 'b1', name: '小甲' }, modeLast: 'b1' }, AUTO: Partial<State> = { mode: 'auto', modeBot: { id: 'b1', name: '小甲' }, modeLast: 'b1' }
const UI: Parameters<typeof panel>[1] = { drawer: false, open: '', asking: '', busy: '', menu: '', modes: false, sure: false, ack: false, pick: '', of: '', redo: '' }
const P = (s: Partial<State> = {}, ui = {}) => String(panel(S(s), { ...UI, ...ui }, NOW))
/** 「其他设置」里那几行数字：后台交出来的原样，还没照语言写成字。 */
const RAW_FIELDS = (['quietSeconds', 'holdSeconds'] as const).map((key): Raw.FieldView => { const f = FIELDS[key]; return { key, label: f.label, note: f.note, unit: f.unit ?? '', def: f.def, min: 1, max: 600 } })
const WEB = { tab: 'connections', bot: '', manual: false, eye: false, leaving: false, filter: 'all', dirty: false, sure: false, ack: false, pick: '', of: '', cutting: '' }
const W = (s: Partial<State> = {}, ui = {}) => String(page(S(s), en(RAW_FIELDS), { ...WEB, ...ui }, NOW))
const step = (status: string, o = {}): Partial<State> => ({ view: { at: 'login' }, login: { ...IN, who: null, step: { n: 1, web: false, link: '', status, qr: qrPath(SCAN_URL), expiresAt: NOW + 600000, admin: '', message: '', ...o } as never } })

test('英文面板：列表、底栏、菜单都是英文；bot、机器人、公司和人的中文名字原样留着', () => {
  const t = P(COPILOT); clean(t, '列表')
  has(t, 'DingTalk', 'v9.8.7', 'Bots', 'Copy invite', 'Copy ID', 'Settings', 'Disconnect', '>Connect</button>', 'Copilot · 小甲', 'More settings', 'Only bots on this computer are shown here'); has(t, '小甲助手', '小甲', '小乙', '小测', '甲公司')
  const out = P({ login: { ...IN, who: null } }); clean(out, '没登录'); has(out, 'Not signed in', 'Sign in', 'Personal events · Silent')
  for (const [name, x] of [['菜单', P({}, { menu: 'open' })], ['问要不要退出', P({}, { menu: 'ask' })], ['问要不要断开', P({}, { asking: 'x1' })], ['正在检查', P({ checking: true, checkedAt: 0, rows: [], login: { ...IN, checked: false, who: null } })], ['没有 bot', P({ rows: [] })]] as const) clean(x, name)
  has(P({}, { menu: 'ask' }), 'Sign out'); has(P({ rows: [] }), 'No bots yet')
  const bad = P({ rows: [R({ connection: C({ health: LOST }) }), R({ botId: 'b2', botName: '小乙', foundAt: NOW })], issues: [I()] }, { drawer: true, open: 'x1' }); clean(bad, '有问题的一行'); has(bad, 'Reconnect', 'The robot was deleted or reset in DingTalk', '1 issue needs attention', '>New<')
})
test('英文面板：三种模式是整句，不是把词拼起来；全自动停下的每一种原因都有英文的说法', () => {
  const pop = P(COPILOT, { modes: true }); clean(pop, '模式面板'); has(pop, 'Personal events mode', 'Silent', 'Copilot', 'Autopilot', 'Everyday', 'At work', 'Time off', 'Listens and reminds, never acts')
  const sure = P(COPILOT, { modes: true, sure: true, pick: 'b1' }); clean(sure, '确认开全自动'); has(sure, 'Turn on Autopilot?', '&quot;小甲&quot; will send messages and act in DingTalk in your name.', 'Handled by', 'I understand and want it to act for me', '>Turn on</button>')
  const on = P(AUTO); clean(on, '全自动运行中'); has(on, 'Autopilot on', 'Autopilot · 小甲', '>Stop</button>'); not(on, 'Autopilotrunning', 'undefined')
  for (const why of ['auth', 'denied', 'self'] as const) { const s = { ...AUTO, halt: { why, mode: 'auto' as const, name: '小甲', n: 0 } }; for (const [name, x] of [[`面板 ${why}`, P(s)], [`模式面板 ${why}`, P(s, { modes: true })], [`网页 ${why}`, W(s, { tab: 'events' })]] as const) { clean(x, name); has(x, 'Autopilot paused') } }
  for (const mode of ['auto', 'copilot'] as const) for (const why of ['paused', 'gone'] as const) { const s: Partial<State> = { mode: why === 'paused' ? mode : 'off', modeBot: why === 'paused' ? { id: 'b1', name: '小甲' } : null, modeLast: 'b1', halt: { why, mode, name: '小甲', n: 4 }, rows: [R({ paused: why === 'paused', gone: why === 'gone' }), R({ botId: 'b2', botName: '小乙' })] }; for (const [name, x] of [[`面板 ${why} ${mode}`, P(s)], [`模式面板 ${why} ${mode}`, P(s, { modes: true })], [`网页 ${why} ${mode}`, W(s, { tab: 'events' })]] as const) { clean(x, name); has(x, 'paused') } }
  const choose = { halt: { why: 'choose' as const, mode: 'copilot' as const, name: '', n: 4 } }; clean(P(choose), '待选 bot'); clean(P(choose, { modes: true }), '待选 bot 的模式面板'); has(P(choose), 'Events · pick a bot', 'Pick a bot')
  // 一句是一句：每种停下的原因、每种模式的说明都是从文字表里整句取的，英文里没有中文的标点，也没有落下没填的空。
  for (const why of ['auth', 'self', 'denied', 'gone', 'paused'] as const) for (const mode of ['auto', 'copilot'] as const) { const said = stopped(modeOf(S({ ...(mode === 'auto' ? AUTO : COPILOT), halt: { why, mode, name: '小甲', n: 2 } }))); assert.ok(said.length > 10, `${why} ${mode}`); assert.equal(left(said), '', `${why} ${mode}`); not(said, '{', 'undefined', 'ui.stopped') }
  for (const row of MODES()) for (const x of row.slice(1, 5)) { assert.ok(x && !CJK.test(x), `模式 ${row[0]}：${x}`) }
  for (const [id, name, desc] of EVENTS()) { assert.ok(name && desc && !CJK.test(name + desc), `事件 ${id}`); not(name + desc, 'ui.event.') }
})
test('英文面板：登录着几家公司，一家一行；过期的、提醒停了的都有英文的说法和按钮', () => {
  const two = P({ ...M2(), ...COPILOT }); clean(two, '两家'); has(two, '2 accounts', '甲公司', '乙公司', '>Default<', 'Add')
  const old = P({ ...M2({ expired: true, state: 'stopped' }), ...COPILOT }); clean(old, '过期'); has(old, 'Sign-in expired', 'Sign in again')
  const down = P({ ...M2({ state: 'stopped', why: "Can't connect to DingTalk. Retrying automatically", act: 'retry' }), ...COPILOT }); clean(down, '提醒停了'); has(down, 'Reminders stopped', "Can&#39;t connect to DingTalk. Retrying automatically", '>Retry</button>')
  for (const [name, x] of [['菜单', P(M2(), { menu: 'open', of: 'c2:u2' })], ['问要不要退出这家', P(M2(), { menu: 'ask', of: 'c2:u2' })], ['只提醒', P({ ...M2({ quiet: true }), ...AUTO })]] as const) clean(x, name)
  const ask = leaveAsk(S(M2()), 'c2:u2'), all = leaveAsk(S(), ''); assert.equal(left(ask), ''); assert.equal(left(all), ''); has(ask, '乙公司', '甲公司'); assert.notEqual(ask, all)
})
test('英文面板：登录和连机器人的每一步、后台没回应的那一屏', () => {
  for (const x of ['ENV', 'TOOL', 'CODE', 'WAITING', 'EXPIRED', 'OFFLINE', 'ERROR', 'DENIED', 'LIMITED', 'BROWSER', 'UNOPENED', 'APPLY', 'APPROVING', 'UNAPPROVED', 'SUCCESS']) clean(P(step(x, x === 'SUCCESS' ? { who: WHO } : {})), `登录 ${x}`)
  has(P(step('WAITING')), 'Scan to sign in', 'Scan with DingTalk on your phone', 'Valid for 10:00', 'New code', '>Back<'); has(P(step('EXPIRED')), 'This QR code has expired')
  const no = P(step('DENIED', { message: '您暂无权限', admin: '陈一' })); has(no, "DingTalk didn&#39;t let you sign in", 'DingTalk says', '您暂无权限', '(admin: <strong class="strong">陈一</strong>)', 'Use browser', 'Copy note for admin', 'CLI 数据访问权限'); assert.equal(left(no.split('您暂无权限').join('')), '', '钉钉的原话照原样，别的都是英文')
  for (const x of ['STARTING', 'WAITING', 'EXPIRED', 'SCANNED', 'CREATING', 'PUBLISHING', 'APPROVING', 'SUCCESS', 'ERROR']) clean(P({ view: { at: 'connect', botId: 'b2' }, scan: SCAN({ status: x as never }), rows: x === 'SUCCESS' ? [LINKED, R({ botId: 'b2', botName: '小乙', connection: C({ id: 'x2' }) })] : TWO }), `连机器人 ${x}`)
  has(P({ view: { at: 'connect', botId: 'b2' }, scan: SCAN() }), 'Connect &quot;小乙&quot;', 'Scan to choose a robot')
  const dead = String(bare('9.8.7', 'No reason given')), wait = String(bare('9.8.7', '')); clean(dead, '后台没回应'); clean(wait, '还在等后台'); has(dead, "The plugin isn&#39;t responding", 'DingTalk', 'v9.8.7')
})
test('英文设置网页：五页、确认删除的那一问、请从面板重新打开的那一屏', () => {
  const conn = W(); clean(conn, '机器人连接'); has(conn, 'DingTalk Settings', 'Robot connections', 'Personal events', 'Other settings', 'Recent issues', 'Accounts and data', 'Connected', 'Last message', 'Who can ask it to send files', 'You and the list', 'Copy invite', '小甲助手', '陈一')
  for (const [name, x] of [['没有连接', W({ rows: [R()] })], ['自己填', W({}, { manual: true })], ['只有主人能要文件', W({ rows: [R({ connection: C({ files: 'owner' }) })] })], ['连接有问题', W({ rows: [R({ connection: C({ health: LOST }) })] })]] as const) clean(x, name)
  const ev = W(COPILOT, { tab: 'events' }); clean(ev, '个人事件'); has(ev, 'Personal events', 'Silent', 'Copilot', 'Autopilot', 'Direct messages', 'Status by event type'); for (const s of [{}, AUTO, { ...M2(), ...COPILOT }, { login: { ...IN, who: null } }, { rows: [] }]) clean(W(s, { tab: 'events' }), '个人事件的几种情况'); clean(W(COPILOT, { tab: 'events', sure: true, pick: 'b1' }), '网页上确认开全自动')
  const issues = W({ issues: [I(), I({ key: 'k2', endAt: NOW - 1000, level: 'warning', badge: 'Reconnecting', act: '' })] }, { tab: 'issues' }); clean(issues, '最近问题'); has(issues, 'Recent issues', 'Reconnect', '小甲'); clean(W({}, { tab: 'issues' }), '没有问题')
  const acc = W({}, { tab: 'account' }); clean(acc, '账号与数据'); has(acc, 'Accounts and data', '小测', '甲公司', 'Sign out'); for (const [name, x] of [['确认退出', W({}, { tab: 'account', leaving: true })], ['没登录', W({ login: { ...IN, who: null } }, { tab: 'account' })], ['几家', W(M2(), { tab: 'account' })]] as const) clean(x, name)
  for (const ok of [false, true]) { const w = String(wipeAsk(S(), ok)); clean(w, '删除全部'); has(w, 'Delete', '1 robot connection') }
  const g = String(gone('9.8.7')); clean(g, '请从面板重新打开'); has(g, 'DingTalk Settings', 'Reopen this page from the DingTalk panel in Orca')
})
test('语言那一行：在「其他设置」最上面单独一行，两种语言下写法一样，选了哪个哪个亮；点了发 lang.set', () => {
  const row = (t: string) => /<section class="panel-surface own-card" data-key="lang">.*?<\/section>/s.exec(t)?.[0] ?? '', picked = (t: string) => [...row(t).matchAll(/aria-checked="(\w+)" data-act="lang" data-v="(\w+)"/g)].filter((m) => m[1] === 'true').map((m) => m[2])
  const p = W({}, { tab: 'preferences' }); clean(p, '其他设置'); has(p, 'Other settings', 'Everything has a default and works without changes', 'AI skill', 'Default 60')
  has(row(p), '语言 / Language', '跟随 Orca / Follow Orca', '>中文<', '>English<', 'role="radiogroup"'); assert.ok(p.indexOf('data-key="lang"') < p.indexOf('data-key="ai"') && p.indexOf('data-key="lang"') > 0, '语言在最上面，排在 AI 技能前面')
  assert.deepEqual(picked(p), ['auto']); assert.deepEqual(picked(W({ language: 'zh' }, { tab: 'preferences' })), ['zh']); assert.deepEqual(picked(W({ language: 'en' }, { tab: 'preferences' })), ['en'])
  setLang('zh'); const zh = String(page({ ...S(), lang: 'zh' }, localize(RAW_FIELDS, 'zh'), { ...WEB, tab: 'preferences' }, NOW)); assert.equal(row(zh), row(p), '语言那一行两种语言下一个字都不差'); has(zh, '其他设置', '话没说完时，最多等多久')
  const js = readFileSync(new URL('../src/ui/web.js', import.meta.url), 'utf8'); has(js, "act('lang.set', { language:"); has(readFileSync(new URL('../src/ui/panel.js', import.meta.url), 'utf8'), "ask('panel.here', { locale: locale() })")
})
test('换语言立即生效：同一份情况，中文画一遍、英文画一遍，界面自己的字和后台给的字都跟着换，名字不变', () => {
  const raw = RAW_FIELDS, state = S(COPILOT)
  setLang('zh'); const zp = String(panel({ ...state, lang: 'zh' }, UI, NOW)), zw = String(page({ ...state, lang: 'zh' }, localize(raw, 'zh'), { ...WEB, tab: 'preferences' }, NOW)), zc = forColleague('小甲助手')
  setLang('en'); const ep = String(panel(state, UI, NOW)), ew = String(page(state, localize(raw, 'en'), { ...WEB, tab: 'preferences' }, NOW)), ec = forColleague('小甲助手')
  has(zp, '本机 bot', '复制给同事', '副驾驶 · 小甲', '更多设置'); has(ep, 'Bots', 'Copy invite', 'Copilot · 小甲', 'More settings'); clean(ep, '面板'); not(ep, '本机 bot', '更多设置')
  has(zw, '话没说完时，最多等多久', '默认 60'); has(ew, 'Default 60'); clean(ew, '其他设置'); not(ew, '话没说完时')
  for (const t of [zp, ep, zw, ew]) has(t, '小测'); has(zc, '小甲助手'); has(ec, '小甲助手'); assert.equal(left(ec), '', '复制给同事的那段话'); assert.notEqual(zc, ec)
})
test('很窄的面板放得下英文：底栏右边备了短的那份，样式里只对英文让一让，字号一处不改', () => {
  const t = P(COPILOT); has(t, '<span class="more-long">More settings</span><span class="more-short">Settings</span>', '<span class="mode-label mode-long">Copilot · 小甲</span><span class="mode-label mode-short">Copilot</span>')
  const css = (f: string) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), 'utf8'), panelCss = css('panel.css'), webCss = css('web.css')
  has(panelCss, '.more-short { display: none; }', ':lang(en) .sub-header .plugin-name { display: none; }'); has(webCss, ':lang(en) .app-shell { grid-template-columns: 264px minmax(0, 1fr); }', '.lang-row { flex-wrap: wrap;')
  for (const [f, text] of [['panel.css', panelCss], ['web.css', webCss]] as const) for (const m of text.matchAll(/[^{}]*:lang\(en\)[^{}]*\{([^{}]*)\}/g)) assert.ok(!/font-size|zoom|transform|letter-spacing/.test(m[1]!), `${f}：英文放不下只换短词、让位置，不缩小字：${m[0].trim()}`)
})
