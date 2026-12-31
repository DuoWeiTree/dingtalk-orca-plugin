// 钉钉里谁能搜到机器人。这是钉钉那边的「可见范围」，由公司管理员在钉钉里放开，插件只看不改。搜得到它的人发消息来，插件都交给 bot。
// 只读：按机器人的 clientId 找到它的应用，再读范围和版本。结果只放在内存里，不落盘；不定时读。
// 分两种：自动的（启动、打开设置）和人点的（刷新、刚扫码连上）。这个登录没给过授权时，dws 会自己打开授权网页，所以自动的只用读成过的登录，而且挡住不让开网页；人点的才让开。
import type { Binding } from './config'
import { existsSync, readFileSync } from 'node:fs'
import { authText, DENIED, errorOf, how, runDws, type Ran } from './dws'
import { explain, type Log } from './log'
import type { Entry } from './login'
import { noBrowser, seesScreen, withBrowser } from './open'
import type { Reach } from './protocol'
import { writePrivate } from './store/files'
import { forLog, inZh, list, m, type Msg, type Text } from './text'
type Rec = Record<string, unknown>
/** 一条命令最多等多久。真机上每条不到一秒。 */
const WAIT = 15000
/** 钉钉给的四类范围，编号照原样留着，不给界面、不进日志。except：另外设了不可见的人、部门之类。 */
export type Scope = { all: boolean; hidden: boolean; users: string[]; depts: string[]; roles: string[]; groups: string[]; except: boolean }
/** 找到的应用：在登录着的哪一家，它的编号，范围，发布过没有。 */
export type App = { key: string; corpId: string; userId: string; appId: string; scope: Scope; released: boolean }
/** lost：每一家都明确说没有。failed：没读成，不知道是什么样，why 是写给人看的原因。 */
export type Got = { at: 'app'; app: App; org: string } | { at: 'lost' } | { at: 'failed'; why: Text; org: string }
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v), str = (v: unknown): string => (typeof v === 'string' ? v : '')
/** none 是钉钉明确回了「没有这样的」；late 是等到时间了。said 是原话，只进日志；why 给人看。 */
type Answer = { ok: true; data: Rec; meta: Rec } | { ok: false; none: boolean; why: Text; said: string; /** 缺授权时是哪一种，PAT_ 开头。 */ pat: string }
const OFFLINE = /sending request|send request|dial tcp|no such host|i\/o timeout|connection re(fused|set)|network is unreachable|TLS handshake|deadline exceeded/i
/** 看一条命令回了什么。失败时原因在正常输出的 JSON 里，出错输出是空的；也有别的命令那种写在出错输出里的。dws 固定用中文跑，照它的原话认，不跟界面语言走；给人看的原因是「哪一句」。 */
export function readAnswer(r: Ran, waited = WAIT): Answer {
  const no = (why: Text, said: string, none = false, pat = ''): Answer => ({ ok: false, none, why, said, pat }), coded = (k: 'reach.offline' | 'reach.refused' | 'reach.failed', code: string): Msg => (code ? m('dws.coded', { what: m(k), code }) : m(k))
  if (r.bad) return no(m('dws.unusable'), forLog(`没运行起来：${explain(r.bad)}`))
  if (r.code === null || (r.code !== 0 && r.ms >= waited)) return no(m('reach.timeout'), forLog(`超时：等了 ${r.ms}ms 还没有结果，不等了`))
  let x: unknown; try { x = JSON.parse(r.out) } catch { x = null } // 不是 JSON，下面分别说
  if (r.code === 0) return isObj(x) && isObj(x.data) && !x.error ? { ok: true, data: x.data, meta: isObj(x.meta) ? x.meta : {} } : no(m('reach.unreadable'), forLog(isObj(x) ? `失败：格式不对，最外层有 ${Object.keys(x).join('、') || '空的'}` : `失败：输出不是 JSON，一共 ${r.out.length} 个字`))
  const e = isObj(x) && isObj(x.error) ? x.error : null
  if (e) {
    const type = str(e.type), sub = str(e.subtype), code = typeof e.upstream_code === 'number' ? String(e.upstream_code) : str(e.upstream_code), message = str(e.message)
    return no(coded(OFFLINE.test(message) ? 'reach.offline' : 'reach.refused', code), forLog(`失败：type=${type} subtype=${sub} upstream_code=${code} message=${message}`), type === 'api' && sub === 'business_error') // 码有好几种，意思没确认，不按码分
  }
  const { message, server } = errorOf(r); if (server.startsWith('PAT_')) return no(authText(server), forLog(`失败：缺授权，它说：${message}`), false, server); return no(OFFLINE.test(message) ? m('reach.offline') : x === null && !r.err.trim() ? m('reach.unreadable') : coded('reach.failed', server), forLog(`失败：${x === null ? '输出不是 JSON，' : ''}它说：${message}`))
}
/** 读可见范围。键不对就返回 null，不猜。 */
export function readScope(d: Rec): Scope | null {
  const list = (k: string): string[] | null => (Array.isArray(d[k]) ? (d[k] as unknown[]).map(String) : null), [users, depts, roles, groups] = ['userIds', 'departmentIds', 'roleIds', 'dynamicGroupCodes'].map(list)
  if (typeof d.allVisible !== 'boolean' || typeof d.hidden !== 'boolean' || !users || !depts || !roles || !groups) return null
  const except = ['invisibleUserScopes', 'invisibleDepartmentScopes', 'invisibleRoleScopes', 'invisibleDynamicGroupScopes'].some((k) => (Array.isArray(d[k]) ? (d[k] as unknown[]).length > 0 : str(d[k]).trim() !== '')) // 没有时是空字符串
  return { all: d.allVisible, hidden: d.hidden, users, depts, roles, groups, except }
}
/** 现在谁能搜到它，几个字。whole：全公司都能。 */
export function words(a: App): { value: Text; whole: boolean } {
  const { scope: s } = a, n = (l: string[], k: 'reach.users' | 'reach.depts' | 'reach.roles' | 'reach.groups'): Msg[] => (l.length ? [m(k, { n: l.length })] : []), some = [...n(s.users, 'reach.users'), ...n(s.depts, 'reach.depts'), ...n(s.roles, 'reach.roles'), ...n(s.groups, 'reach.groups')], no = (value: Text): { value: Text; whole: boolean } => ({ value, whole: false })
  if (!a.released) return no(m('reach.unreleased')); if (s.hidden) return no(m('reach.hidden')); if (s.all) return { value: m(s.except ? 'reach.allExcept' : 'reach.all'), whole: true }
  return no(!some.length ? m('reach.nobody') : some.length === 1 && s.users.length === 1 && s.users[0] === a.userId ? m('reach.onlyYou') : list(some))
}
/** 界面上写成什么样。不是全公司的，下面写一句要放开该找谁；只是告诉一声，不算问题。 */
export function describe(g: Got | undefined, busy: boolean, many: boolean): Reach {
  /** 登录着几家时，前面带上是哪一家的。公司名是别人起的，照原样。 */
  const of = (org: string, text: Text): Text => (many && org ? m('reach.at', { org, text }) : text), r = (value: Text, note: Text = ''): Reach => ({ busy, value, note })
  if (!g) return busy ? r(m('reach.reading')) : r(m('reach.unread'), m('reach.unread.note'))
  if (g.at === 'failed') return r(m('reach.unknown'), of(g.org, g.why))
  if (g.at === 'lost') return r(m('reach.lost'), m('reach.lost.note'))
  const w = words(g.app); return r(of(g.org, w.value), w.whole ? '' : m(!g.app.released ? 'reach.note.publish' : g.app.scope.hidden ? 'reach.note.hidden' : 'reach.note.open'))
}
type How = { /** 人点的。 */ asked: boolean; /** 挡着不让开网页。 */ quiet: boolean; cli: string; env: NodeJS.ProcessEnv }
export function createReach(o: { log: Log; cli: () => string | null; /** 登录着的几家，过期的也在里面。 */ all: () => Entry[]; changed: () => void; /** 记着哪些登录读成过。 */ file: () => string; /** 挡网页用的文件夹。 */ shield: () => string; /** 一条命令最多等多久，测试里短一点。 */ wait?: number }) {
  const { log, wait = WAIT } = o, kept = new Map<string, { clientId: string; /** 读的时候能用的是哪几家。 */ seen: string; got: Got }>(), going = new Map<string, { asked: boolean; p: Promise<void> }>(), told = new Set<string>(); let line: Promise<unknown> = Promise.resolve(), dead = false, marks: Set<string> | null = null
  const good = (): Entry[] => o.all().filter((e) => e.state === 'ok'), sig = (): string => good().map((e) => e.key).sort().join(), byWhom = (asked: boolean): string => forLog(asked ? '人点的' : '自动的')
  /** 哪些登录（公司:人）读成过。读不出来就当都没有，等人点。 */
  function known(): Set<string> {
    if (marks) return marks; marks = new Set(); const f = o.file()
    try { if (existsSync(f)) { const x = JSON.parse(readFileSync(f, 'utf8')) as { ok?: unknown }; if (Array.isArray(x.ok)) for (const k of x.ok) if (typeof k === 'string') marks.add(k) } } catch (e) { log.say(`哪些登录读成过，这份记录读不出来，当作都没有：${explain(e)}`) }
    return marks
  }
  function mark(e: Entry, on: boolean): void {
    const m = known(); if (m.has(e.key) === on) return; if (on) m.add(e.key); else m.delete(e.key)
    log.say(`「${e.label}」${on ? '读成了，记下来，以后启动和打开设置时自动读' : '缺授权，去掉「读成过」的记号，等人点「刷新」'}`); try { writePrivate(o.file(), JSON.stringify({ ok: [...m] }, null, 2) + '\n') } catch (x) { log.say(`哪些登录读成过，没存下来：${explain(x)}`) }
  }
  /** 用这一家的登录问一次。每次都记：哪家公司、哪个 bot、哪条命令、谁要读的、开不开得了网页、多久、怎么结束的。编号不进日志。 */
  async function ask(w: How, bot: string, e: Entry, args: string[], hide: string[]): Promise<Answer> {
    const full = [...args, '--profile', `${e.corpId}:${e.userId}`, '--format', 'json'], r = await runDws(w.cli, full, wait, undefined, undefined, w.env).done, a = readAnswer(r, wait), clean = (s: string): string => hide.reduce((t, id) => (id ? t.replaceAll(id, '***') : t), s)
    log.say(`看钉钉里谁能搜到「${bot}」的机器人：「${e.label}」${how(w.cli, full, r)}，${byWhom(w.asked)}，${w.quiet ? '不带屏幕，挡着不开网页' : seesScreen(w.env) ? '带屏幕' : '这台电脑没有屏幕，开不了网页'}，${a.ok ? '成功' : clean(a.said).slice(0, 400)}`); return a
  }
  /** 能去问的几家：存着是哪家的，只有那一家。 */
  const mineOf = (b: Binding): Entry[] => o.all().filter((e) => !b.robot?.corpId || e.corpId === b.robot.corpId)
  /** 返回 null：自动读没有结论，照「还没读」写，等人点。 */
  async function look(b: Binding, clientId: string, asked: boolean): Promise<Got | null> {
    const bot = b.bot?.name ?? '', cli = o.cli(), failed = (why: Text, org = ''): Got => { log.say(`看钉钉里谁能搜到「${bot}」的机器人：没读成，${org && `「${org}」`}${inZh(why)}`); return { at: 'failed', why, org } }
    if (!cli) return failed(m('reach.noTool')); if (!o.all().length) return failed(m('reach.signedOut'))
    const mine = mineOf(b); if (!mine.length) return failed(m('reach.otherCompany'))
    let w: How; if (asked) w = { asked, quiet: false, cli, env: await withBrowser(cli, log) }; else { const q = noBrowser(cli, o.shield(), log); if (!q) return null; w = { asked, quiet: true, ...q } }
    /** 缺授权：去掉记号。人点的写该怎么办；自动的没有开过网页，等人点。 */
    const lacks = (e: Entry, a: Answer & { ok: false }): Got | null => { mark(e, false); return a.pat === DENIED ? failed(authText(DENIED), e.label) : !asked ? null : failed(m(seesScreen(w.env) ? 'reach.auth.open' : 'reach.auth.noBrowser'), e.label) }
    const hits: { e: Entry; data: Rec }[] = [], clean: Entry[] = [], bad: { why: Text; org: string }[] = [], /** 每一家问下来怎样，只进日志。 */ each: string[] = []; let hide = [clientId, ...o.all().flatMap((e) => [e.corpId, e.userId])], unasked = false, short: { e: Entry; a: Answer & { ok: false } } | null = null
    // 要问好几家时，人点的也先都挡着问一遍：在别家找到了，就不用为这一家弹网页
    const first = asked && mine.filter((e) => e.state === 'ok').length > 1 ? noBrowser(cli, o.shield(), log) : null, get = (h: How, e: Entry): Promise<Answer> => ask(h, bot, e, ['dev', 'app', 'get', '--app-key', clientId], hide)
    for (const e of mine) { // 一家一家来，免得一下开好几个 dws
      if (e.state !== 'ok') { bad.push({ why: m('reach.expired'), org: e.label }); each.push(forLog(`「${e.label}」登录过期了，没问`)); continue }
      if (!asked && !known().has(e.key)) { unasked = true; each.push(forLog(`「${e.label}」还没读成过，没问`)); continue }
      const a = await get(first ? { asked, quiet: true, ...first } : w, e); if (dead) return null
      if (!a.ok) { each.push(forLog(`「${e.label}」${a.none ? '没有' : a.pat ? '缺授权' : '没问成'}`)); if (a.pat) { mark(e, false); if (!short || short.a.pat === DENIED) short = { e, a } } else if (a.none) clean.push(e); else bad.push({ why: a.why, org: e.label }); continue }
      const same = a.data.appKey === clientId && !!str(a.data.unifiedAppId); each.push(forLog(`「${e.label}」${same ? '有' : a.data.appKey === undefined ? '回了一个应用，但没写是哪个机器人的，不算' : a.data.appKey !== clientId ? '回的是别的机器人的应用，不算' : '回了应用，但没有它的编号，不算'}`)); if (same) hits.push({ e, data: a.data }); else clean.push(e)
    }
    const corps = new Set(hits.map((h) => h.e.corpId)), hit = hits[0] // 同一家公司登录着两个人，看到的是同一个，用头一个
    log.say(`找「${bot}」的机器人是哪家的：${each.join('；')}。${corps.size > 1 ? '不止一家有，分不清' : hit ? `认定是「${hit.e.label}」` : bad.length || short || unasked ? '没有一家找到，但有的没问成，先不下结论' : '哪家都没有'}`)
    if (corps.size > 1) return failed(m('reach.ambiguous'))
    if (!hit) {
      if (short) { if (first && short.a.pat !== DENIED) { const a = await get(w, short.e); if (dead) return null; if (!a.ok && a.pat) short.a = a } return lacks(short.e, short.a) } // 刚才挡着，这次让它开网页
      if (unasked) return null; if (bad.length) return failed(bad[0]!.why, bad[0]!.org); for (const e of clean) mark(e, true); return { at: 'lost' }
    }
    const { e } = hit, appId = str(hit.data.unifiedAppId), read = (...args: string[]): Promise<Answer> => ask(w, bot, e, ['dev', 'app', ...args, '--unified-app-id', appId], hide); hide = [appId, ...hide]
    const s = await read('scope', 'get'); if (!s.ok) return s.pat ? lacks(e, s) : failed(s.why, e.label); const scope = readScope(s.data); if (!scope) return failed(m('reach.unreadable'), e.label)
    const v = await read('version', 'list', '--page-size', '50'); if (!v.ok) return v.pat ? lacks(e, v) : failed(v.why, e.label); if (!Array.isArray(v.data.items)) return failed(m('reach.unreadable'), e.label)
    const released = (v.data.items as unknown[]).some((x) => isObj(x) && x.versionStatus === 'RELEASE'), page = isObj(v.meta.pagination) ? v.meta.pagination : {}; if (!released && page.endpoint_exhausted === false) return failed(m('reach.tooMany'), e.label) // get 里的 versionStatus 不可信，只看版本列表
    const app: App = { key: e.key, corpId: e.corpId, userId: e.userId, appId, scope, released }
    log.say(`钉钉里能搜到「${bot}」的机器人的：「${e.label}」${inZh(words(app).value)}。全公司 ${scope.all ? '是' : '否'}，隐藏 ${scope.hidden ? '是（什么意思还没实测过）' : '否'}，${scope.users.length} 人、${scope.depts.length} 个部门、${scope.roles.length} 个角色、${scope.groups.length} 个动态组，${scope.except ? '另外设了不可见的，' : ''}发布过 ${released ? '是' : '否'}`)
    mark(e, true); return { at: 'app', app, org: e.label }
  }
  /** 读一个连接，几个连接排着队来。正在读的不重复读；自动的正在读，人又点了，就接着再读一遍。 */
  function one(b: Binding, asked: boolean): Promise<void> {
    const clientId = b.robot?.clientId, had = going.get(b.id); if (had && (had.asked || !asked)) return had.p; if (!clientId || dead) return Promise.resolve()
    const p: Promise<void> = line.then(async () => { if (dead) return; const seen = sig(), got = await look(b, clientId, asked); if (dead) return; if (got) kept.set(b.id, { clientId, seen, got }); else kept.delete(b.id) }).catch((e: unknown) => { log.say(`看钉钉里谁能搜到它时出错：${explain(e)}`); kept.set(b.id, { clientId, seen: sig(), got: { at: 'failed', why: m('reach.crashed'), org: '' } }) }).finally(() => { if (going.get(b.id)?.p === p) going.delete(b.id); if (!dead) o.changed() })
    line = p; going.set(b.id, { asked, p }); return p
  }
  /** 自动的读，该不该去：登录着的里面，没有一个读成过，就等人点。 */
  function may(b: Binding): boolean {
    const l = mineOf(b).filter((e) => e.state === 'ok'); if (!l.length || !o.cli() || l.some((e) => known().has(e.key))) return true
    if (!told.has(b.id)) { told.add(b.id); log.say(`看钉钉里谁能搜到「${b.bot?.name ?? ''}」的机器人：自动的，没有去读，${l.map((e) => `「${e.label}」`).join('')}还没读成过，怕弹出授权网页，等人点「刷新」`) } return false
  }
  /** 手上的结果。换了机器人、那一家退出了、登录的公司变了，旧的就不算数。 */
  function got(b: Binding): Got | undefined {
    const x = kept.get(b.id); if (!x || x.clientId !== b.robot?.clientId) return undefined
    return x.got.at === 'app' ? (good().some((e) => e.key === (x.got as { app: App }).app.key) ? x.got : undefined) : x.seen === sig() ? x.got : undefined
  }
  return {
    /** asked：人点的，缺授权时可以打开网页；不是人点的，怎么都不开。why 只写进日志。 */
    read(l: Binding[], why: string, asked: boolean): Promise<void> { const now = l.filter((b) => b.robot && (!going.has(b.id) || (asked && !going.get(b.id)!.asked)) && (asked || may(b))); if (now.length) log.say(`去看钉钉里谁能搜到机器人：${why}（${byWhom(asked)}），${now.length} 个`); const all = Promise.all(l.map((b) => (now.includes(b) ? one(b, asked) : going.get(b.id)?.p))).then(() => undefined); if (now.length) o.changed(); return all },
    view: (b: Binding): Reach | null => (b.robot ? describe(got(b), going.has(b.id), o.all().length > 1) : null), got,
    /** 「删除全部」以后，记号也没了。 */
    forget(): void { marks = null; told.clear(); kept.clear() },
    stop(): void { dead = true }
  }
}
