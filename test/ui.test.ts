// 面板和本机网页画出来的样子：每种情况都有话说，别人起的名字进不了网页代码，还没做的功能如实写「还没有」。
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { overall, type Health, type Personal } from '../src/checks'
import { NOTHING, type Halt } from '../src/events'
import { DEFAULTS, FIELDS } from '../src/fields'
import type { Issue } from '../src/issues'
import type { BotRow, Company, Connection, EventRow, Scan, State, Traffic } from '../src/protocol'
import { qrPath } from '../src/qr'
import { panel } from '../src/ui/panel-view.js'
import { page, wipeAsk } from '../src/ui/web-view.js'
import { SCAN_URL } from './help'
const NOW = Date.now(), H = (o: Partial<Health> = {}): Health => ({ tone: 'success', word: '已连接', detail: '收发正常', how: '', act: '', ...o }), LOST = H({ tone: 'danger', word: '需重连', detail: '钉钉里的机器人已被删除或重置', act: 'reconnect' })
const T = (o: Partial<Traffic> = {}): Traffic => ({ since: NOW - 3600000, lastAt: 0, downSince: 0, downTimes: 0, downSeconds: 0, waiting: 0, waitingSince: 0, trouble: null, code: null, strangers: [], ...o })
const C = (o: Partial<Connection> = {}): Connection => ({ id: 'x1', robotName: '小甲助手', named: true, robotId: 'robot-id-full', health: H(), ownerName: '甲', confirmed: true, who: 'owner', files: 'list', list: [], outside: 'reply', reply: '不在范围内', live: T(), ...o })
const R = (o: Partial<BotRow> = {}): BotRow => ({ botId: 'b1', botName: '小甲', paused: false, gone: false, foundAt: 0, connection: null, ...o }), LINKED = R({ connection: C() }), TWO = [LINKED, R({ botId: 'b2', botName: '小乙' })]
const S = (o: Partial<State> = {}): State => ({ checking: false, checkedAt: 1, overall: { text: '', tone: 'warning', tip: '' }, problems: [], canKeep: true, rows: TWO, scan: null, view: { at: 'list' }, login: { checked: true, who: null, all: [], step: null }, issues: [], companies: [], events: NOTHING, mode: 'off', modeBot: null, modeLast: '', halt: null, personal: '', spare: [], options: { ...DEFAULTS }, root: '/r', version: '9.8.7', ...o })
const SCAN = (o: Partial<Scan> = {}): Scan => ({ n: 1, botId: 'b2', botName: '小乙', status: 'WAITING', qr: qrPath(SCAN_URL), expiresAt: NOW + 600000, message: '', note: '', ...o })
const I = (o: Partial<Issue> = {}): Issue => ({ key: 'k', source: '小甲', level: 'danger', badge: '需重连', msg: '钉钉里的机器人已被删除', act: 'reconnect', botId: 'b1', id: 'x1', at: NOW, endAt: 0, ...o })
const P = (s: Partial<State> = {}, ui = {}) => String(panel(S(s), { drawer: false, open: '', asking: '', busy: '', menu: '', modes: false, sure: false, ack: false, pick: '', of: '', redo: '', ...ui }, NOW))
const FIELD = [{ key: 'holdSeconds', label: '话没说完时，最多等多久', note: '说明', unit: '秒', def: 60, min: 10, max: 600 }]
const W = (s: Partial<State> = {}, ui = {}) => String(page(S(s), FIELD, { tab: 'connections', bot: '', want: '', agreed: false, manual: false, eye: false, leaving: false, filter: 'all', dirty: false, sure: false, ack: false, pick: '', of: '', ...ui }, NOW))
const has = (t: string, ...w: string[]) => { for (const x of w) assert.ok(t.includes(x), `少了：${x}`) }, not = (t: string, ...w: string[]) => { for (const x of w) assert.ok(!t.includes(x), `多了：${x}`) }
const JARGON = /Client ID|Client Secret|AppKey|AppSecret|Stream|MCP|mcp|工具/
/** 这个按钮能不能点。 */
const off = (t: string, act: string) => new RegExp(`<button[^>]*data-act="${act}"[^>]* disabled`).test(t)

test('二维码：四周留白，画的点都在里面', () => { const q = qrPath(SCAN_URL + 'x'.repeat(200)), at = [...q.path.matchAll(/M(\d+)[ ,](\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]); assert.ok(at.length > 100); assert.ok(at.flat().every((n) => n >= 2 && n < q.size - 2)) })
test('面板列表：连着的能复制、能设置、能断开；没连的一个「连接」；没有专业词，不提工具；个人事件写开着几个', () => {
  const t = P(); has(t, '小甲助手', '复制给同事', 'data-text="robot-id-full"', '设置', '断开', '小乙', '>连接</button>', '这里只显示这台电脑上的 bot', '钉钉登录', '个人事件 · 默认', 'aria-expanded="false"', '更多设置'); assert.ok(!JARGON.test(t)); assert.ok(!off(t, 'connect')); not(t, '确认断开', '刚发现')
  has(P({}, { asking: 'x1' }), '确认断开', '取消', 'data-tip="不会删钉钉里的机器人"'); not(t, '不会删'); const note = '换了机器人，名单已清空', done = SCAN({ botId: 'b1', status: 'SUCCESS', qr: null, note }); has(P({ scan: done }), note, '知道了'); not(P({ scan: { ...done, note: '' } }), '知道了'); has(P({ scan: done, view: { at: 'connect', botId: 'b1' } }), note, '已连上钉钉'); has(P({ rows: [R({ foundAt: NOW - 5000 })] }), '刚发现'); not(P({ rows: [R({ foundAt: NOW - 61000 })] }), '刚发现'); not(P({ rows: [R({ connection: C({ named: false }) })] }), '复制给同事')
  has(P({ rows: [] }), '还没有 bot'); has(P({ rows: [], checkedAt: 0 }), 'spinner'); assert.ok(off(P({ canKeep: false }), 'connect')); assert.ok(off(P({ checkedAt: 0 }), 'connect'))
})
test('面板：不正常的说得出原因，点一下能处理；异常的数目和清单对得上', () => {
  const rows = [R({ connection: C({ health: LOST }) })], t = P({ rows, issues: [I(), I({ key: 'old', endAt: NOW })] }); has(t, '需重连', '重连</button>', '<span class="tabular">1</span>'); not(t, 'row-alert-strip', 'issue-item')
  const wide = P({ rows }, { open: 'x1' }); has(wide, LOST.detail); assert.equal(wide.split('>重连</button>').length, 2); not(wide, '重新连接'); has(P({ rows, issues: [I()] }, { drawer: true }), '1 处需要关注', '钉钉里的机器人已被删除', 'aria-label="关闭" data-tip="关闭"'); has(P({ rows: [R({ connection: C({ health: H({ tone: 'warning', word: '重连中', act: 'retry' }) }) })] }, { open: 'x1' }), '立即重试')
  const gone = P({ rows: [R({ gone: true, connection: C({ health: H({ tone: 'danger', word: 'bot 没了', how: '不要了就点「断开」。' }) }) })] }); has(gone, 'bot 没了', '断开', '<span class="count-pill tabular">0</span>'); not(gone, '在浏览器打开详细设置')
})
test('面板：扫码的每一步都有话说，能回去、能取消、能换新码', () => {
  const v = (o: Partial<Scan>, x: Partial<State> = {}) => P({ view: { at: 'connect', botId: 'b2' }, scan: SCAN(o), ...x })
  has(v({}), '连接「小乙」', '扫码选择机器人', '<path d="M', '有效期 10:00', '换一个码', '返回'); has(v({ status: 'STARTING', qr: null }), 'spinner'); has(v({ message: '现在问不到结果' }), '现在问不到结果')
  for (const [status, ...w] of [['SCANNED', '请在手机上选择机器人'], ['SELECTING', '请在手机上选择机器人'], ['CREATING', '正在建机器人'], ['PUBLISHING', '正在发布机器人'], ['APPROVING', '等管理员审批', '取消等待', '重新打开 Orca 会接着等'], ['EXPIRED', '二维码已过期', '换一个新的码'], ['ERROR', '没连上', '某个原因', '重新扫码'], ['FAIL', '没连上', '某个原因']] as const) has(v({ status, qr: null, message: status === 'ERROR' || status === 'FAIL' ? '某个原因' : '' }), ...w)
  has(v({ status: 'SUCCESS', qr: null }, { rows: [R({ botId: 'b2', botName: '小乙', connection: C() })] }), '已连上钉钉', '小甲助手', '复制给同事', '复制 ID', '完成')
  const l = P({ scan: SCAN({ status: 'APPROVING', qr: null }) }); has(l, '待审批', '取消等待', '截止'); has(P({ scan: SCAN({ status: 'ERROR', qr: null }) }), '没连上'); has(P({ view: { at: 'connect', botId: 'gone' }, scan: SCAN() }), '本机 bot')
})
const G = (status: string, o = {}) => P({ view: { at: 'login' }, login: { checked: true, who: null, all: [], step: { n: 1, web: false, link: '', status, qr: qrPath(SCAN_URL), expiresAt: NOW + 600000, admin: '', message: '', ...o } as never } }), WHO = { name: '小测', org: '假公司' }
test('面板：登录的每一步都有话说，都回得去；没开通时有没有管理员名字各说各的', () => {
  for (const x of ['ENV', 'TOOL', 'CODE', 'WAITING', 'EXPIRED', 'OFFLINE', 'ERROR', 'DENIED', 'LIMITED', 'BROWSER', 'UNOPENED', 'APPLY', 'APPROVING', 'UNAPPROVED']) { const t = G(x); has(t, 'login-close', '返回'); not(t, 'undefined', 'null', 'NaN'); assert.ok(!/dws|CLI| style=/.test(t.replace('『CLI 数据访问权限』', '')), x) }
  has(G('WAITING'), '扫码登录钉钉', '有效期 10:00', '换一个码', 'login-open'); has(G('WAITING', { message: '现在问不到结果' }), '现在问不到结果'); has(G('EXPIRED'), '二维码已失效', '换一个新的码'); has(G('ERROR', { message: '某个原因' }), '某个原因'); has(G('DENIED', { message: '您暂无权限' }), '钉钉说', '您暂无权限', '可能选错了公司，或这家还没开通。', 'data-act="login-web"', '重新扫码', '复制给管理员的话', 'data-text="请帮我在钉钉管理后台开通『CLI 数据访问权限』，谢谢！"'); has(G('LIMITED', { admin: '张三、李四' }), '（管理员：<strong class="strong">张三、李四</strong>）。', '或这家没有给你开通')
  has(G('BROWSER'), '登录时可以选公司', '等待浏览器完成确认…', 'login-open', '改用二维码'); has(G('UNOPENED', { link: 'https://x/?a=1&b="<' }), '浏览器没打开', 'data-text="https://x/?a=1&amp;b=&quot;&lt;"', '复制网址'); has(G('APPLY'), '这家公司还没开通', '回到浏览器'); has(G('APPROVING'), '批了再来登录也行', '先取消'); has(G('UNAPPROVED'), '管理员还没批', '重新登录', 'login-web'); has(G('ERROR', { web: true }), 'login-web'); not(G('ERROR'), 'login-web')
  has(P({ view: { at: 'login' }, login: { checked: true, who: WHO, all: [], step: { n: 1, web: false, link: '', status: 'SUCCESS', qr: null, expiresAt: 0, admin: '', message: '' } } }), '小测', '假公司', '进入面板')
})
test('登录着的是谁：面板和网页都写；菜单里能换账号、能退出，退出要再点一次；没登录写还没有', () => {
  const l = { checked: true, who: WHO, all: [], step: null }, t = P({ login: l }); has(t, '小测', '假公司', '本机共用'); not(t, 'login-out'); has(P({ login: l }, { menu: 'open' }), '登录另一家公司', '退出登录'); not(P({ login: l }, { menu: 'open' }), 'login-out'); has(P({ login: l }, { menu: 'ask' }), '退出后，本机所有 bot 都用不了你的钉钉，直到重新登录。', 'login-out'); has(P(), '钉钉登录', '还没有', '扫码登录钉钉'); not(P({ login: { checked: false, who: null, all: [], step: null } }), '扫码登录钉钉')
  const w = W({ login: l }, { tab: 'account' }); has(w, '小测', '假公司', '本机 bot 共用', '登录另一家公司', '退出登录'); not(w, 'login-out', ' style='); has(W({ login: l }, { tab: 'account', leaving: true }), 'login-out', '确认退出', '退出后，本机所有 bot 都用不了你的钉钉，直到重新登录。'); const evil = { ...l, who: { name: '<img src=x>', org: '"><script>' } }; for (const h of [P({ login: evil }), W({ login: evil }, { tab: 'account' }), G('DENIED', { admin: '"><script>' }), G('ERROR', { message: '<script>' }), G('DENIED', { message: '<script>' })]) not(h, '<img src=x', '<script>')
})
const K = (key: string, org: string, o: Partial<Company> = {}): Company => ({ key, org, name: '小测', current: false, expired: false, until: 0, watch: true, quiet: false, state: 'on', why: '', act: '', events: NOTHING.map((e) => ({ ...e, on: true, status: 'on' })), ...o }), ONE = K('c1:u1', '甲公司', { current: true }), L2 = { checked: true, who: WHO, all: [{ key: 'c1:u1' }, { key: 'c2:u2' }] as never, step: null }
const M2 = (o: Partial<Company> = {}, x: Partial<State> = {}): Partial<State> => ({ login: L2, mode: 'copilot', modeBot: { id: 'b1', name: '小甲' }, companies: [ONE, K('c2:u2', '乙公司', o)], ...x })
test('只登录一家：面板、网页和从前一样，没有一家一行，也没有按公司的开关', () => {
  const s: Partial<State> = { login: { ...L2, all: [] }, companies: [ONE], mode: 'copilot', modeBot: { id: 'b1', name: '小甲' } }; for (const t of [P(s), P(s, { menu: 'open' }), W(s, { tab: 'events' }), W(s, { tab: 'account' })]) not(t, 'org-', 'default-tag', '只退出这家', '接收提醒的公司', '1 家', '设为默认', '几家公司'); has(P(s), 'account-bar', '本机共用')
})
test('登录着几家：面板一家一行，写着哪家是默认；菜单只开在点的那一家上，默认那家没有「设为默认」；退出要再点一次，说清别家不受影响', () => {
  const t = P(M2()); has(t, '钉钉账号', '>2</span>', '加一家', '甲公司', '乙公司', '>默认</span>', 'AI 没说是哪家公司时，默认用这家'); not(t, 'account-bar', '设为默认', '登录过期', '提醒停了', '只提醒')
  const m = P(M2(), { menu: 'open', of: 'c2:u2' }); has(m, '小测 · 乙公司', 'data-act="prefer" data-id="c2:u2"', '只退出这家'); not(m, 'login-out', '小测 · 甲公司'); not(P(M2(), { menu: 'open', of: 'c1:u1' }), '设为默认'); has(P(M2(), { menu: 'ask', of: 'c2:u2' }), '退出「乙公司」？本机 bot 将用不了这家公司的钉钉，甲公司不受影响。', 'data-act="login-out" data-id="c2:u2"')
})
test('一家出问题只动它那一行：按钮跟着原因走，登录没了是重新登录，监听起不来是重试并写原因；只提醒的看得出', () => {
  const x = P(M2({ expired: true, state: 'stopped', why: '登录过期了，收不到提醒', act: 'login' })); has(x, 'is-issue', '登录过期', 'data-act="relogin" data-org="乙公司">重新登录'); not(x, '重试</button>', '提醒停了'); const y = P(M2({ state: 'stopped', why: '该组织未开通此事件', act: 'retry' })); has(y, 'is-warn', '提醒停了', '该组织未开通此事件', 'data-act="company-retry" data-id="c2:u2">重试'); not(y, '重新登录')
  const q = P(M2({ quiet: true }, { mode: 'auto' })); has(q, '>只提醒</button>', '全自动还没算上这一家，点一下确认'); has(P(M2({ quiet: true, why: '钉钉要你先授权，先只提醒你' }, { mode: 'auto' })), 'data-tip="钉钉要你先授权，先只提醒你">只提醒'); has(W(M2({ quiet: true }, { mode: 'auto' }), { tab: 'events' }), '>只提醒</button>')
})
test('加一家和重新登录的扫码页各说各的；登录成功写的是刚登录的那一家', () => {
  const v = (o: object, ui = {}) => P({ ...M2(), view: { at: 'login' }, login: { ...L2, step: { n: 1, web: false, link: '', status: 'WAITING', qr: qrPath(SCAN_URL), expiresAt: NOW + 600000, admin: '', message: '', ...o } as never } }, ui); has(v({}), '登录另一家公司', '已登录的公司不会退出'); has(v({}, { redo: '乙公司' }), '重新登录「乙公司」', '别家公司不受影响'); const d = v({ status: 'SUCCESS', who: { name: '小测', org: '丙公司' } }); has(d, '丙公司'); not(d, '假公司')
})
test('网页：几家时有「接收提醒的公司」，每家一个开关；各类事件按公司看；过期的不列进去；全关了说得清；账号页一家一行', () => {
  const e = { tab: 'events' }, t = W(M2(), e); has(t, '接收提醒的公司', '默认全收 · 2 / 2 家', 'aria-label="接收乙公司的提醒"', 'data-act="see" data-id="c2:u2"', '正常 8 / 8', '已登 2 家 · 默认 假公司', '>2 家</span>'); const off2 = K('c2:u2', '乙公司', { events: [{ id: 'dm', status: 'failed', on: true, why: '某个原因', lastAt: 0 }] }).events; has(W(M2({ events: off2 }), { ...e, of: 'c2:u2' }), '1 项没开成', '某个原因'); not(W(M2({ events: off2 }), e), '某个原因')
  const x = W(M2({ expired: true, state: 'stopped', act: 'login' }), e); has(x, '接收中 · 1 / 2 家', '登录已过期 · 别家不受影响', '重新登录', '各类事件状态 · 甲公司'); not(x, 'data-act="see"'); has(W(M2({ state: 'stopped', why: '某个原因', act: 'retry' }), e), '提醒停了：某个原因', 'data-act="company-retry"', 'data-act="watch"'); has(W(M2({ watch: false, state: 'off' }), e), '不收这家提醒', 'aria-checked="false"'); has(W({ ...M2(), companies: [ONE, K('c2:u2', '乙公司')].map((c) => ({ ...c, watch: false, state: 'off' as const })) }, e), '当前没有开启任何公司的提醒开关'); not(W(M2({}, { mode: 'off', modeBot: null }), e), '接收提醒的公司')
  const a = { tab: 'account' }, w = W(M2({ expired: true, state: 'stopped' }), a); has(w, '已登录的钉钉公司', '登录另一家公司', '登录过期', '设为默认', '只退出这家'); not(w, 'login-out', '本机 bot 共用', ' style='); has(W(M2(), { ...a, leaving: true, of: 'c2:u2' }), '退出「乙公司」？', 'data-act="login-out" data-id="c2:u2"'); const evil = '<img src=x>'; for (const h of [P(M2({ org: evil, name: evil, why: evil, state: 'stopped' }), { menu: 'ask', of: 'c1:u1' }), W(M2({ org: evil, name: evil, why: evil, state: 'stopped' }), e), W(M2({ org: evil, name: evil }), { ...a, leaving: true, of: 'c1:u1' })]) not(h, '<img')
})
test('别人起的名字、发来的话里有网页代码：只当文字显示', () => {
  const x = '<img src=x onerror="a()">\'&', c = C({ robotName: x, robotId: x, ownerName: '', who: 'list', reply: x, list: [{ key: x, name: x }], health: { ...LOST, detail: x }, live: T({ strangers: [{ key: x, name: x, at: 1 }], code: { code: x, until: NOW } }) }), s: Partial<State> = { rows: [R({ botName: x, connection: c })], issues: [I({ source: x, msg: x, key: x })], spare: [{ id: x, robotName: x }], root: x }
  const all = [P(s, { drawer: true, open: 'x1' }), P({ ...s, view: { at: 'connect', botId: 'b1' }, scan: SCAN({ botId: 'b1', botName: x, status: 'ERROR', message: x }) }), ...['connections', 'issues', 'account'].map((tab) => W(s, { tab, manual: true })), String(wipeAsk(S(s), false))]; for (const t of all) { not(t, '<img', 'onerror="'); assert.ok(!/undefined|\[object|NaN|null/.test(t), t.match(/.{30}(undefined|\[object|NaN|null).{10}/)?.[0]) }
})
test('网页的连接页：情况、复制、三种范围；放宽要先勾；名单能加能去；没有内联样式（会被挡掉）', () => {
  const t = W(); has(t, '机器人连接', '持续连通', '1 小时', '只有主人', '名单外的人来找时', '谁可以让它发文件', '只能发这个 bot 自己文件夹里的文件', 'aria-checked="false"', 'aria-expanded="false"'); not(t, '前请确认', '已在名单里'); assert.ok(!JARGON.test(t))
  const w = W({}, { want: 'everyone' }); has(w, '放宽为「所有人」前请确认', '同事有可能通过它看到你本人的消息', '我了解这个风险'); assert.ok(off(w, 'widen')); assert.ok(!off(W({}, { want: 'everyone', agreed: true }), 'widen')); not(w, '名单外的人来找时'); has(W({ rows: [R({ connection: C({ who: 'everyone', confirmed: false }) })] }), '放宽为「所有人」前请确认')
  const l = W({ rows: [R({ connection: C({ who: 'list', list: [{ key: 'k1', name: '乙' }], live: T({ strangers: [{ key: 'k2', name: '丙', at: 1 }, { key: 'k1', name: '乙', at: 1 }] }) }) })] }); has(l, '1 人', '移除', '加入'); assert.equal(l.split('data-act="person-in"').length, 2); has(W({ rows: [R({ connection: C({ who: 'list' }) })] }), '名单还是空的', '最近没有其他人找过它')
  has(W({ rows: [R({ connection: C({ ownerName: '' }) })] }), '还不知道谁是主人', '给我口令'); has(W({ rows: [R({ connection: C({ ownerName: '', live: T({ code: { code: '绑定-ABCD', until: NOW } }) }) })] }), '绑定-ABCD', '换一句')
  const m = W({ spare: [{ id: 'x9', robotName: '旧机器人' }] }, { manual: true }); has(m, '机器人 ID', '密钥', 'type="password"', 'data-tip="显示"', '用以前存好的「旧机器人」', '<option value="b2">'); not(m, '<option value="b1">'); has(W({ rows: [] }), '还没有连上的机器人')
  for (const tab of ['connections', 'events', 'preferences', 'issues', 'account']) assert.ok(!/ style=| on\w+=/.test(W({ issues: [I()] }, { tab, manual: true })))
})
const IN: Partial<State> = { login: { checked: true, who: WHO, all: [], step: null } }, ON: Partial<State> = { ...IN, mode: 'copilot', modeBot: { id: 'b1', name: '小甲' }, modeLast: 'b1' }, AUTO: Partial<State> = { ...ON, mode: 'auto' }
const E = (o: Partial<Record<EventRow['id'], Partial<EventRow>>>): EventRow[] => NOTHING.map((e) => ({ ...e, ...o[e.id] }))
test('个人事件：四种样子各写各的，开关、标题上的数、侧边的数、面板底下的数都对得上', () => {
  const events = E({ dm: { status: 'failed', why: '这台电脑上另一个程序已经在收' }, at: { status: 'on', on: true, lastAt: NOW - 18 * 60000 }, mail: { status: 'opening', on: true }, calendar: { status: 'failed', on: true, why: '<b>连不上' } }), t = W({ events, ...ON }, { tab: 'events' }), row = (id: string) => t.split('data-key="').find((x) => x.startsWith(id + '"'))!
  has(t, '2 项没开成', '正常 1 / 8', '副驾驶 · 1 失败'); not(t, '<b>', 'disabled', 'undefined'); has(row('dm'), '没开成', '这台电脑上另一个程序已经在收', '重试', 'aria-checked="false"', 'data-v="on"'); has(row('at'), '正常接收', '18 分钟前', 'aria-checked="true"', 'data-v="off"'); has(row('mail'), '正在打开…', 'aria-busy="true"', 'data-v=""'); has(row('calendar'), 'class="switch on"', '重试', '&lt;b&gt;连不上'); has(row('todo'), '已关闭', '—')
  has(P({ events, ...ON }), '副驾驶 · 1 没开成', '副驾驶(1)', 'dot-danger'); has(P({ events, ...ON }, { menu: 'open' }), '本机共用 · 副驾驶'); has(P({ issues: [I({ act: 'events' })] }, { drawer: true }), 'data-tab="events">设置'); has(P({ issues: [I({ act: 'login' })] }, { drawer: true }), 'data-act="login">扫码登录钉钉'); has(W({ issues: [I({ act: 'events' })] }, { tab: 'issues' }), '去个人事件重试')
})
test('网页的其他几页：个人事件八行都关着；设置、问题、删除全部', () => {
  const none = W(IN, { tab: 'events' }); not(none, 'role="switch"', '<select'); has(none, '默认', '副驾驶', '全自动', '不监听任何事件'); const e = W(ON, { tab: 'events' }); assert.equal(e.split('role="switch"').length, 9); assert.equal(e.split('已关闭').length, 9); has(e, '正常 0 / 8'); not(e, 'disabled', '没开成')
  const p = W({}, { tab: 'preferences' }); has(p, 'value="60"', '默认 60', '恢复默认'); assert.ok(off(p, 'prefs')); assert.ok(!off(W({}, { tab: 'preferences', dirty: true }), 'prefs'))
  const issues = [I(), I({ key: 'b', source: '小乙', endAt: NOW, msg: '断过' }), I({ key: 'c', act: 'retry' }), I({ key: 'd', act: 'settings' })], q = (filter: string) => W({ issues }, { tab: 'issues', filter }); has(q('all'), '去侧边栏重连', '立即重试', '>设置</button>', '断过', '已恢复'); not(q('open'), '断过'); not(q('done'), '去侧边栏重连'); has(W({}, { tab: 'issues' }), '暂无相关记录')
  has(W({}, { tab: 'account' }), '删除全部设置和记录', '不会删除钉钉里的机器人', '/r'); const d = String(wipeAsk(S(), false)); has(d, '全部 1 个机器人连接', '无法恢复', '清空个人事件订阅与消息限制设置'); not(d, '同时删除已保存的个人事件'); has(String(wipeAsk(S({ personal: '/p' }), false)), '同时删除已保存的个人事件'); has(W({ personal: '/p' }, { tab: 'account' }), '个人事件存在 /p'); assert.ok(off(d, 'wipe-yes')); assert.ok(!off(String(wipeAsk(S(), true)), 'wipe-yes'))
})
test('样子只有一份：颜色变量、按钮、转圈都在共用的那份里，两边用到的变量都有，深色和浅色一样全；图标线宽统一', () => {
  const read = (n: string) => readFileSync(new URL(`../src/ui/${n}`, import.meta.url), 'utf8'), theme = read('theme.css'), names = (t: string) => [...t.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]!), cutAt = theme.indexOf('html.dark {'), light = names(theme.slice(0, cutAt)), dark = names(theme.slice(cutAt))
  for (const f of ['panel.css', 'web.css']) { const t = read(f); assert.deepEqual(names(t), [], f); assert.ok(!/^\.(btn|spinner|help-chip)[\w-]* \{/m.test(t), f); for (const m of t.matchAll(/var\((--[\w-]+)\)/g)) assert.ok(light.includes(m[1]!), `${f} 用了没有的 ${m[1]}`) }
  assert.deepEqual(light.filter((n) => /^--(bg|border|text-(primary|secondary|muted|inverse)|accent|ok|warn|danger|tooltip|shadow)/.test(n) && !dark.includes(n)), [])
  for (const m of read('common.js').matchAll(/<svg width="(\d+)".*?<\/svg>/g)) for (const w of m[0].matchAll(/stroke-width="([\d.]+)"/g)) assert.equal(w[1], Number(m[1]) >= 20 ? '1.75' : '1.5', m[0].slice(0, 80))
})
const Z = E(Object.fromEntries(NOTHING.map((e) => [e.id, { status: 'on', on: true }]))), HALT = (why: 'paused' | 'gone' | 'choose', mode: 'copilot' | 'auto'): Partial<State> => ({ ...IN, mode: why === 'paused' ? mode : 'off', modeBot: why === 'paused' ? { id: 'b1', name: '小甲' } : null, modeLast: 'b1', halt: { why, mode, name: why === 'choose' ? '' : '小甲', n: 4 }, rows: [...(why === 'gone' ? [] : [R({ paused: why === 'paused' })]), R({ botId: 'b2', botName: '小乙', connection: null })] })
test('三种模式：没登录、没有 bot 时后两种点不了，也说了为什么；开全自动要先勾', () => {
  const cards = (t: string, act = 'mode|sure') => [...t.matchAll(new RegExp(`<button[^>]*(?:mode-card|mode-opt)[^>]*data-act="(?:${act})" data-v="(\\w+)"[^>]*>`, 'g'))].filter((m) => m[0].includes(' disabled')).map((m) => m[1])
  for (const [t, say, no] of [[W({}, { tab: 'events' }), '请先登录钉钉', ['off', 'copilot', 'auto']], [P({}, { modes: true }), '请先登录钉钉', ['copilot', 'auto']], [W({ ...IN, rows: [] }, { tab: 'events' }), '这台电脑上还没有 bot', ['copilot', 'auto']], [P({ ...IN, rows: [] }, { modes: true }), '这台电脑还没有 bot', ['copilot', 'auto']], [W(IN, { tab: 'events' }), '副驾驶', []], [P(IN, { modes: true }), '副驾驶', []]] as const) { has(t, say); assert.deepEqual(cards(t), no) }
  const sure = [P(ON, { modes: true, sure: true }), W({ ...ON, events: Z }, { tab: 'events', sure: true })]; for (const t of sure) { has(t, '「小甲」会以你的名义在钉钉里', 'data-act="mode" data-v="auto" data-bot="b1" disabled'); not(t, '您') } has(P(ON, { modes: true, sure: true, ack: true, pick: 'b2' }), '「小乙」会以你的名义', 'data-v="auto" data-bot="b2" >开启全自动'); not(P(ON, { sure: true }), 'role="dialog"')
  const pop = P(ON, { modes: true }); has(pop, 'role="dialog"', 'aria-controls="mode-pop"', 'aria-expanded="true"', '交给 bot', 'data-tip="关闭"', '<option value="b1" selected>'); assert.equal(pop.split('aria-checked="true"').length, 2)
})
test('三种模式：全自动开着一直有一条，能一下切回；停了就说停了，不说运行中；升级来的说清楚停了几项', () => {
  const run = P({ ...AUTO, events: Z }), web = W({ ...AUTO, events: Z }, { tab: 'events' }); has(run, '全自动运行中', 'role="status"', '>切回</button>', '全自动 · 小甲', '由「小甲」代你处理'); has(web, '全自动运行中', '切回副驾驶', '回到默认', '正常 8 / 8'); for (const t of [P({ ...ON, events: Z }), P(IN), W({ ...ON, events: Z }, { tab: 'events' })]) not(t, '全自动运行中', '切回')
  for (const why of ['paused', 'gone'] as const) { const s = HALT(why, 'auto'), p = P(s, { modes: true }), w = W(s, { tab: 'events' }), said = why === 'gone' ? '「小甲」已被删除，全自动已暂停' : '「小甲」已暂停，全自动已暂停'; for (const t of [p, w]) { has(t, said, '回到默认', '<option value="b2" selected>'); not(t, '全自动运行中', '<option value="b1"') } has(p, '全自动已暂停 · 换 bot', '>处理</button>', 'data-v="auto" data-bot="b2">恢复'); has(w, '换它继续', '已暂停') }
  has(P(HALT('gone', 'copilot'), { modes: true }), '事件已暂停 · 换 bot', '监听已暂停'); has(P(HALT('paused', 'copilot'), { modes: true }), '提醒已暂停'); not(P(HALT('gone', 'copilot')), 'auto-strip'); const alone = { ...HALT('paused', 'auto'), rows: [R({ paused: true })] }; not(P(alone, { modes: true }), '恢复</button>'); not(W(alone, { tab: 'events' }), '换它继续')
  const old = HALT('choose', 'copilot'); has(P(old, { modes: true }), '个人事件 · 待选 bot', '之前开着的 4 项已先暂停', 'data-v="copilot" data-bot="b1">继续'); has(W(old, { tab: 'events' }), '按副驾驶继续', '先用默认', '待选 bot')
  for (const why of ['auth', 'denied'] as const) { const st = { ...AUTO, events: Z, halt: { why, mode: 'auto' as const, name: '小甲', n: 0 } }, said = `${why === 'auth' ? '钉钉要你先授权' : '公司的钉钉不让这样做'}，全自动已暂停`; for (const t of [P(st, { modes: true }), W(st, { tab: 'events' })]) { has(t, said, '>重试</button>', '回到默认', 'data-v="auto" data-bot="b1"'); not(t, '全自动运行中', '换一个 bot') } has(W(st, { tab: 'events' }), '正常 8 / 8') }
  const dead = { ...AUTO, events: E({ dm: { status: 'failed', on: true, why: '连不上钉钉，会自动再试' } }) }; for (const t of [P(dead, { modes: true }), W(dead, { tab: 'events' })]) { has(t, '全自动已暂停', '1 项'); not(t, '全自动运行中') }
})
test('设置网页：快的一档写清是私聊、@我的、审批、会议，默认 15 秒；慢的一档写清是日历、待办、邮件、没 @ 的群消息，默认 5 分钟', () => {
  const fields = (['urgentSeconds', 'slowMinutes'] as const).map((key) => { const { label, note, unit, def } = FIELDS[key]; return { key, label, note, unit: unit!, def, min: 1, max: 600 } }), p = String(page(S({}), fields, { tab: 'preferences', bot: '', want: '', agreed: false, manual: false, eye: false, leaving: false, filter: 'all', dirty: false, sure: false, ack: false, pick: '', of: '' }, NOW)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  assert.match(p, /私聊、@我的、审批、会议，停几秒交给 bot 默认 15 秒/); assert.match(p, /日历、待办、邮件、没 @ 的群消息，攒几分钟一起交 默认 5 分钟/)
})
test('状态栏：只报最要紧的一种，都在 16 个字以内；颜色的意思提示里也说到', () => {
  const p = (o: Partial<Personal> = {}): Personal => ({ in: true, mode: 'off', halt: null, bot: '客服小助手一号', failed: 0, dead: false, ...o }), h = (tone: Health['tone'] = 'success') => ({ ...H({ tone, word: '重连中' }), bot: '小甲' }), halt = (why: Halt['why'], mode: 'copilot' | 'auto'): Halt => ({ why, mode, name: '小甲', n: 4 }), O = (x: Partial<Personal>, all: ReturnType<typeof h>[] = []) => { const o = overall([], all, p(x)); assert.ok([...o.text].length <= 16, o.text); assert.match(o.tip, /^钉钉：/); return [o.tone, o.text] }
  assert.deepEqual(O({ in: false }), ['neutral', '钉钉：未登录']); assert.deepEqual(O({}), ['neutral', '钉钉：已登录']); assert.deepEqual(O({}, [h(), h()]), ['neutral', '钉钉：连着 2 个']); assert.deepEqual(O({ mode: 'copilot' }, [h(), h()]), ['neutral', '钉钉：副驾驶 · 连着 2 个']); assert.deepEqual(O({ mode: 'copilot', failed: 4 }), ['danger', '钉钉：副驾驶·4项失败']); assert.deepEqual(O({ mode: 'auto' }, [h()]), ['warning', '钉钉：全自动（客服小助手…）'])
  assert.deepEqual(O({ halt: halt('choose', 'copilot') }), ['warning', '钉钉：待选 bot']); assert.deepEqual(O({ halt: halt('gone', 'copilot') }), ['danger', '钉钉：个人事件已暂停']); assert.deepEqual(O({ mode: 'auto', halt: halt('paused', 'auto') }, [h('danger')]), ['danger', '钉钉：全自动已暂停']); assert.deepEqual(O({ mode: 'auto', dead: true, failed: 8 }), ['danger', '钉钉：全自动已暂停']); assert.deepEqual(O({ mode: 'auto' }, [h('danger')]), ['danger', '钉钉：1 处要处理']); assert.deepEqual(O({}, [h('warning')]), ['warning', '钉钉：有 1 处要看看']); assert.match(overall([], [h('warning')], p({ mode: 'auto' })).tip, /代你处理消息.*小甲：重连中/)
})
test('看得出是哪一版：面板「…」菜单最下面和设置网页的页脚都写着；没读到就不写', () => {
  const l = { checked: true, who: WHO, all: [], step: null }; for (const menu of ['open', 'ask']) { const t = P({ login: l }, { menu }); has(t, '版本 9.8.7'); if (menu === 'open') assert.ok(t.indexOf('版本 9.8.7') > t.indexOf('退出登录')) } not(P({ login: l }), '版本'); not(P({ login: l, version: '' }, { menu: 'open' }), '版本')
  const m = P(M2(), { menu: 'open', of: 'c2:u2' }); has(m, '版本 9.8.7'); assert.equal(m.split('版本 9.8.7').length, 2); for (const tab of ['connections', 'events', 'preferences', 'issues', 'account']) has(W({ login: l }, { tab }), '版本 9.8.7'); not(W({ version: '' }), '版本')
})
