// 入口。启用后常驻：先检查一遍，再等面板和本机网页的操作。收发消息的事在 link.ts，每个连接一份。
import type { OrcaWorkerApi } from 'orca/worker'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { health, isConnecting, machineProblems, overall, type Health, type Problem } from './checks'
import { changeBinding, changeOptions, dropOldAccess, emptyConfig, newBinding, oldAccess, readConfig, removeBinding, type Binding } from './config'
import { checkCredentials, type Verdict } from './dingtalk/credentials'
import { beginScan, waitScan, type End, type Robot } from './dingtalk/registration'
import { createAi, NO_AI } from './ai'
import { findDws, oldDws, ownPlace, removeDws } from './dws'
import { DEFAULTS, FIELDS, FILES, isOption, optionProblem, SCANNER, type Files, type Options } from './fields'
import { createCompanies } from './companies'
import { isKind, isMode, NOTHING } from './events'
import { homePaths, prepareHome, type Home } from './home'
import { createIssues, type Trouble } from './issues'
import { isLanguage, keepLocale, pickLang, readLocale, systemLocale, type Language } from './lang'
import { createLogin } from './login'
import { clearLeftovers, createLink, type Link } from './link'
import { createLog, explain, head, span, type Log } from './log'
import { readVersion } from './manifest'
import { ask } from './orca/cli'
import { openUrl } from './open'
import { listBots, OTHER, type Bot, type Bots } from './orca/bots'
import { watchBots } from './orca/watch'
import type { Actions, BotRow, Connection, Done, FieldView, Opened, PanelActions, Person, Scan, State, Traffic, WebActions } from './protocol'
import { qrPath } from './qr'
import { beginRun } from './runs'
import { canKeep, clearHooks, clearPending, clearSecret, keepHooks, keepPending, keepSecret, readHooks, readPending, readSecret, type Pending } from './secret'
import { createQuery } from './query'
import { createReach } from './reach'
import { SKILL } from './skill'
import { cat, dot, forLog, inZh, lang, list, m, say, sent, setLang, time, told, whyOf, type Msg, type Text } from './text'
import { createWeb } from './web'

const robotName = (b: Binding): Text => b.robot ? b.robot.name || m('worker.robot.unnamed', { id: head(b.robot.clientId) }) : m('worker.robot.none')
/** 原因加怎么办，连成一段：中间和结尾各一个句号，不重复。 */
const both2 = (a: Text, b: Text): Text => sent(dot(a), b)
/** 给面板用的代号：面板不需要知道人员 ID。 */
const keyFor = (staffId: string): string => createHash('sha256').update(staffId).digest('hex').slice(0, 16)
const person = (p: { staffId: string; name: string }): Person => ({ key: keyFor(p.staffId), name: p.name })
function traffic(l: Link): Traffic {
  const s = l.status()
  return { since: s.live.since, lastAt: s.lastAt, downSince: s.downSince, downTimes: s.downs.length, downSeconds: Math.round(s.downs.reduce((n, d) => n + d.to - d.from, 0) / 1000), waiting: s.waiting, waitingSince: s.waitingSince, trouble: s.trouble, code: s.code, strangers: s.strangers.map((p) => ({ ...person(p), at: p.at })) }
}
/** 一个连接查到的情况。bot 是 null 表示已经被删，undefined 表示没查到列表。 */
type Fact = { b: Binding; secret: string; hasSecret: boolean; verdict: Verdict | null; bot: Bot | null | undefined }
/** 取消等扫码的原因：换了新的码，旧的那次不用再说什么。 */
const REPLACED = forLog('换了一个码')
/** 插件自己的文件夹。 */
const HERE = fileURLToPath(new URL('..', import.meta.url))
const MINUTE = 60000
/** 登录离到期还有这么久，就提醒重新扫码。平常 dws 会自己续，续不上才走到这一步。 */
const EXPIRING = 5 * 24 * 60 * MINUTE
let stop = (): Promise<void> => Promise.resolve()
export function deactivate(): Promise<void> { return stop() }

export default function activate(orca: OrcaWorkerApi): void {
  const log = createLog((line) => orca.log(line))
  let home: Home | null = null, logging = false, alive = true, run: ReturnType<typeof beginRun> | null = null, bots: Bots = { ok: false, why: m('worker.bots.unchecked') }, scanning: AbortController | null = null, parting: (() => void) | null = null, scanUrl = ''
  /** 正在收发的连接。key 变了（换了机器人、密钥、bot）就要重开一个。 */
  const links = new Map<string, { key: string; link: Link }>(), facts = new Map<string, Fact>()
  /** 开着的时候新发现的 bot，和发现的时间。null 是还没拿到过列表。 */
  let known: Map<string, number> | null = null, problems: Problem[] = [], spare: State['spare'] = [], version = 1, scans = 0
  const issues = createIssues(log)
  let state: State = { checking: true, checkedAt: 0, overall: { text: m('checks.bar', { text: m('worker.checking') }), tone: 'neutral', tip: m('checks.bar', { text: m('worker.checking') }) }, problems: [], canKeep: false, rows: [], scan: null, view: { at: 'list' }, login: { checked: false, who: null, all: [], step: null }, issues: [], companies: [], events: NOTHING, mode: 'off', modeBot: null, modeLast: '', halt: null, personal: '', spare: [], ai: NO_AI, tool: { mine: null, old: null, ask: false }, options: { ...DEFAULTS }, root: '', version: '', lang: lang(), language: 'auto' }
  const crashed = (e: unknown): void => { log.say(`插件自己出错，要退出了：${explain(e)} ${(e as Error)?.stack ?? ''}`); run?.crashed(e) }
  process.on('uncaughtExceptionMonitor', crashed) // 只记下来，照样退出，由 Orca 拉起
  stop = async () => { alive = false; ai.stop(); /* 最先做，是同步的：Orca 最多等两秒，后面的慢了、出错了都不能耽误它 */ run?.asked(); login.stop(); reach.stop(); clearInterval(guard); clearTimeout(soon); watcher.stop(); process.off('uncaughtExceptionMonitor', crashed); parting?.(); scanning?.abort(); await Promise.all([web.stop(), query.stop(), events.stop(), ...[...links.values()].map((x) => x.link.stop(1500))]); run?.stopped() }
  const view = (f: Fact): Connection => {
    const { b } = f, link = links.get(b.id)?.link, h: Health = health(b, f.hasSecret, f.verdict, f.bot, link?.status().live ?? null)
    return { id: b.id, robotName: robotName(b), named: !!b.robot?.name, robotId: link?.status().robotCode || b.robot?.clientId || '', health: h, ownerName: b.owner?.name ?? '', files: b.access.files, list: b.access.list.map(person), live: link ? traffic(link) : null, reach: reach.view(b) }
  }
  state.version = readVersion(path.join(HERE, 'orca-plugin.json'), log)
  log.say(`插件启动：${state.version || '不知道哪一版'}，${process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.versions.node}`}，${process.platform}`)

  // ---------- 语言 ----------
  /** setting 是设置里选的；orcaLocale 是面板报来的 Orca 界面语言；upgraded 是从不分语言的旧版升上来、面板还没报过。 */
  let setting: Language = 'auto', orcaLocale = '', upgraded = false, langSaid = false, needMark = false
  /** 定用哪种语言。第一次和每次换了都写日志：哪种、凭什么。返回换了没有。 */
  function useLang(why: string): boolean {
    const was = lang(), system = systemLocale(); setLang(pickLang(setting, orcaLocale, upgraded, system))
    if (langSaid && lang() === was) return false
    langSaid = true; log.say(`界面语言：${lang() === 'zh' ? '中文' : '英文'}（${why}；设置里选的 ${setting}，Orca 报的 ${orcaLocale || '还没报过'}${upgraded ? '，旧版升上来的先用中文' : ''}，系统 ${system}）`); return lang() !== was
  }
  /** 启动时定一次。要在建文件夹以前看：有上一次的启动记录或设置文件、又没记过 Orca 的语言，就是旧版升上来的。返回是不是头一回装。 */
  function firstLang(h: Home): boolean {
    const kept = readLocale(h.locale, log), ran = existsSync(h.run) || existsSync(h.config)
    if (kept) orcaLocale = kept.orca; else upgraded = ran
    if (existsSync(h.config)) setting = readConfig(h.config).config.options.language
    useLang(forLog('启动')); return !kept && !ran
  }
  // 一启动就定：面板一问就要照它答，不等第一次检查
  try { needMark = firstLang(homePaths()) } catch (e) { useLang(forLog('统一目录在哪都定不了，照系统语言')); log.say(`启动时看不了统一目录，语言先照系统的：${explain(e)}`) }
  state = { ...state, lang: lang(), language: setting }
  const show = (patch: Partial<State>): void => { const next = { ...state, ...patch }; state = { ...next, lang: lang(), language: next.options.language }; version++; if (alive) orca.panels.post('state.changed', state) }
  async function statusBar(): Promise<void> {
    const { tone } = state.overall, text = say(state.overall.text), tooltip = say(state.overall.tip).slice(0, 250), now = JSON.stringify([text, tone, tooltip]); if (now === bar) return
    try { await orca.host.call('statusBar.update', { id: 'state', text, tone, tooltip }); bar = now }
    catch (e) { log.say(`状态栏更新失败：${explain(e)}`) }
  }
  /** 面板最近一次说自己开着。登录要下载、要出二维码，没人看就不做。 */
  let panelAt = 0, greeted = false
  /** 刚启动、第一次检查还没做完时 state 里还是默认值，所以直接读设置文件。 */
  const settings = (): Options => { try { return load().options } catch (e) { log.say(`登录时读设置失败，先用上次的：${explain(e)}`); return state.options } }
  const login = createLogin({ options: settings, log, changed: (l) => { show({ login: l }); refresh() }, who: (all) => events.signed(all), before: (key) => events.hold(key), browse: (url) => openUrl(url, forLog('登录网页'), log), tool: () => { void ai.sync() } })
  const events = createCompanies({ file: () => (home ?? homePaths()).personal, options: () => state.options, bot: (id) => (bots.ok ? bots.bots.find((x) => !x.server && x.id === id) ?? null : undefined), robots: () => [...facts.values()].flatMap((f) => (f.b.robot?.name ? [f.b.robot.name] : [])), onPaused: () => { void lookAgain(forLog('交提醒时发现 bot 暂停了，')) }, limits: () => (state.checkedAt && !state.problems.some((p) => p.id === 'home') ? state.options : null), cli: () => findDws(settings().dwsCli), log, skilled: () => ai.has(), changed: refresh, moved: () => place(), look: () => { void login.look() } })
  const query = createQuery({ log, local: (x) => events.local(x) }), ai = createAi({ log, src: path.join(HERE, 'skills', SKILL), cli: () => findDws(settings().dwsCli), changed: refresh })
  const reach = createReach({ log, cli: () => findDws(settings().dwsCli), all: login.all, changed: refresh, file: () => (home ?? homePaths()).reach, shield: () => (home ?? homePaths()).shield }); let reached = false
  /** 去看钉钉里谁能搜到机器人。asked：人自己点的，缺授权时可以打开网页；别的一律不许。 */
  function lookReach(pick: (b: Binding) => boolean, why: string, asked: boolean): void { void login.look().then(() => reach.read([...facts.values()].map((f) => f.b).filter(pick), why, asked)).catch((e: unknown) => log.say(`看钉钉里谁能搜到机器人，出错：${explain(e)}`)) }
  /** 旧版放在官方位置的那份 dws，启动后认一次。 */
  let old: string | null | undefined
  /** 插件放的 dws：现在下载的，和旧版放的。只看文件在不在，不运行它。 */
  function tool(): State['tool'] {
    if (!home) return { mine: null, old: null, ask: false }; const mine = existsSync(ownPlace()) ? ownPlace() : null, was = old && existsSync(old) ? old : null; if (!mine && !was) return { mine: null, old: null, ask: false }
    const now = findDws(state.options.dwsCli); return { mine: mine ? { place: mine, used: now === mine } : null, old: was ? { place: was, used: now === was } : null, ask: !!was && !existsSync(home.keptDws) }
  }
  /** 查询口：监听着才有，停了就关。 */
  const place = (): void => { void events.settled().then(async (on) => { if (!alive || !home) return; if (on) await query.start(home.ask); else await query.stop(false) }).catch((e: unknown) => log.say(`查询口该开还是该关，没弄成：${explain(e)}`)) }
  /** 刚启动时没登录，就停在登录那一屏。回了列表就不再自动跳。 */
  async function greet(): Promise<void> { if (greeted) return; greeted = true; if (await login.look() && alive && !login.now().who && state.view.at === 'list') { show({ view: { at: 'login' } }); begin() } }
  const begin = (): void => { const l = login.now(); if (state.view.at === 'login' && l.checked && !l.step && Date.now() - panelAt < 8000) login.start() }
  let bar = '', later: NodeJS.Timeout | undefined
  /** 现在有哪些问题：整台电脑的、每个连接的、最近没做成的。 */
  function troubles(linked: Fact[]): Trouble[] {
    const all = login.all(), many = all.length > 1, soon = all.filter((x) => x.state === 'ok' && x.until && x.until - Date.now() < EXPIRING), day = (at: number): Msg => time('$day', at), one = (key: string, level: Trouble['level'], badge: Text, msg: Text): Trouble => ({ key, source: m('worker.login.source'), level, badge, msg, act: 'login', botId: '', id: '' })
    return [...soon.map((x) => one(many ? `login.until.${x.key}` : 'login.until', 'warning', m('worker.login.soon'), many ? m('worker.login.soonOf', { org: x.label, day: day(x.until) }) : m('worker.login.soonOn', { day: day(x.until) }))), ...(many ? all.filter((x) => x.state !== 'ok').map((x) => one(`login.out.${x.key}`, 'danger', m('worker.login.expired'), m('worker.login.expiredOf', { org: x.label }))) : []), ...(login.stray() ? [{ ...one('login.stray', 'warning', m('worker.login.strayBadge'), m('worker.login.stray', { org: login.stray() })), act: '' as const }] : []), ...events.troubles(), ...ai.troubles(), ...problems.map((p): Trouble => ({ key: p.id, source: p.title, level: p.tone === 'danger' ? 'danger' : 'warning', badge: m('worker.todo'), msg: both2(p.detail, p.how), act: 'retry', botId: '', id: '' })),
      ...linked.flatMap((f): Trouble[] => {
        const c = view(f), h = c.health, x = { source: f.bot?.name ?? f.b.bot!.name, botId: f.b.bot!.id, id: f.b.id }, bad = c.live?.trouble
        return [...(h.tone === 'success' || isConnecting(h) ? [] : [{ ...x, key: `${f.b.id}:${inZh(h.word)}`, level: h.tone, badge: h.word, msg: both2(h.detail, h.how), act: h.act }]), ...(bad ? [{ ...x, key: `${f.b.id}:${bad.at}`, level: 'warning' as const, badge: m('worker.failedBadge'), msg: bad.text, act: '' as const }] : [])]
      })]
  }
  /** 用手上已经查到的东西，重新拼出要显示的样子。不联网。 */
  function compose(patch: Partial<State> = {}): void {
    const linked = [...facts.values()], here = bots.ok ? bots.bots.filter((x) => !x.server) : [], used = new Set(linked.map((f) => f.b.bot!.id))
    if (bots.ok) { const at = known ? Date.now() : 0, old: Map<string, number> = known ?? new Map(); known = new Map(here.map((x) => [x.id, old.get(x.id) ?? at])) }
    const row = (id: string, name: string, bot: Bot | null | undefined, f: Fact | null): BotRow => ({ botId: id, botName: name, paused: bot?.paused ?? false, gone: bot === null, foundAt: known?.get(id) ?? 0, connection: f && view(f) })
    const rows = [...linked.map((f) => row(f.b.bot!.id, f.bot?.name ?? f.b.bot!.name, f.bot, f)), ...here.filter((x) => !used.has(x.id)).map((x) => row(x.id, x.name, x, null))]
    issues.sync(troubles(linked))
    const ev = events.now(), list = events.rows(), sick = events.health()
    show({ ...patch, problems, spare, rows, issues: issues.all(), companies: events.list(), events: list, mode: ev.mode, modeBot: ev.bot, modeLast: ev.last, halt: ev.halt, personal: events.place(), ai: ai.view(), tool: tool(), overall: overall(problems, rows.flatMap((r) => (r.connection ? [{ bot: r.botName, ...r.connection.health }] : [])), { in: !!login.now().who, mode: ev.mode, halt: ev.halt, bot: ev.bot?.name ?? '', failed: list.filter((e) => e.on && e.status === 'failed').length, dead: sick.dead, stopped: login.all().length > 1 ? sick.stopped : 0, expired: login.all().length > 1 ? sick.expired : 0 }) }); events.botsChanged(); void statusBar()
  }
  /** 收发情况变了：重新拼一遍。攒一下再发，免得消息多时把界面刷爆。 */
  function refresh(): void { later ??= setTimeout(() => { later = undefined; if (alive && !state.checking) compose() }, 300) } // 正在检查：检查完会一起更新
  /** 让正在收发的连接和设置对上：该开的开，该停的停，只改了设置的不用断开。 */
  async function syncLinks(options: Options): Promise<void> {
    const want = new Map<string, { f: Fact; key: string }>()
    for (const f of facts.values()) if (home && f.secret && f.b.robot && f.bot !== null && f.verdict?.kind !== 'rejected') want.set(f.b.id, { f, key: JSON.stringify([f.b.robot.clientId, f.secret, options.apiBase, f.b.bot!.id]) })
    // 密钥这一次没读出来，不等于没有了：正在收的先不停
    const unread = (id: string): boolean => { const f = facts.get(id); return !!f && f.hasSecret && !f.secret && f.bot !== null }
    await Promise.all([...links].filter(([id, x]) => want.get(id)?.key !== x.key && !unread(id)).map(([id, x]) => { links.delete(id); return x.link.stop() }))
    if (!alive) return
    for (const [id, { f, key }] of want) {
      const botName = f.bot?.name ?? f.b.bot!.name, had = links.get(id)
      if (had) { had.link.update({ binding: f.b, options, botName }); continue }
      try {
        links.set(id, { key, link: createLink({ binding: f.b, clientSecret: f.secret, dir: path.join(home!.data, id), options, botName, log, hooks: { read: () => readHooks(orca, id), keep: (v) => keepHooks(orca, id, v) }, onChange: refresh, whois: login.whois, onPaused: () => { void lookAgain(forLog('交信时发现 bot 暂停了，')) }, unnamed: (n) => n === SCANNER, saying: (x) => events.robotSays(x),
          onOwner: (owner, was) => { inTurn(async () => { const { file, bindings } = load(); if (bindings.some((x) => x.id === id && ((x.owner?.staffId ?? '') === was || (!!owner && x.owner?.staffId === owner.staffId)))) { changeBinding(file, id, { owner }); await reload() } }).catch((e: unknown) => log.say(`主人没记下来：${explain(e)}`)) } }) })
      } catch (e) { log.say(`「${botName}」开始不了收发：${explain(e)}`) }
    }
  }
  /** 停下一个连接，并清掉它留下的东西：Orca 里的标签页、消息记录、附件、回复地址。 */
  async function forget(id: string, cli: string): Promise<void> {
    const x = links.get(id); links.delete(id); await x?.link.stop()
    if (home) await clearLeftovers(path.join(home.data, id), cli, log)
    await clearHooks(orca, id)
  }
  /** 从 0.4.2 和以前升上来的：那时由插件定「谁可以找它」，现在搜得到它的人发消息都理。原来管着的，每个连接告诉一声，再去掉那几项；去掉了也就不会再说第二次。 */
  function upgrade(file: string): void {
    try {
      const { config, broken, raw } = readConfig(file), old = broken ? [] : oldAccess(raw); if (!old.length) return; let kept = true
      for (const { id, was } of old) {
        const b = config.bindings.find((x) => x.id === id); if (!was || !b?.bot) continue
        log.say(`「${b.bot.name}」从这一版起，搜得到它的人发消息都理（原来：${inZh(was)}）`)
        if (!issues.tell({ key: `${id}:open`, source: b.bot.name, badge: m('worker.changed'), msg: m('worker.openToAll', { name: b.robot?.name ?? b.bot.name, was }), botId: b.bot.id, id })) kept = false
      }
      if (!kept) { log.say('「最近问题」没存下来，设置文件里的老几项先留着，下次再去掉'); return }
      dropOldAccess(file); log.say(`设置文件里「谁可以找它」那几项用不着了，去掉了：${old.length} 个连接`)
    } catch (e) { log.say(`设置文件里的老几项没去掉，下次再试，不影响收发：${explain(e)}`) }
  }
  async function check(): Promise<void> {
    show({ checking: true })
    let homeProblem: Text = ''
    try {
      const first = !home; home = homePaths(); if (first) void statusBar() // 状态栏先照定好的语言写「正在检查」
      const notes = prepareHome(home); issues.open(home.issues)
      if (needMark) { needMark = false; keepLocale(home.locale, '', log) } // 新装的记一笔，下次启动才不会当成旧版升上来的
      if (!logging) { log.open(home.logs, readConfig(home.config).config.options.logDays); logging = true; log.say(`统一目录：${home.root}`); run = beginRun(home.run, HERE, (s) => log.say(s)); log.say(`这次为什么启动：${run.why}`) }
      for (const n of notes) log.say(n)
      place()
      if (log.problem()) homeProblem = m('worker.logBroken', { why: log.problem() })
    } catch (e) { homeProblem = whyOf(e); log.say(`统一目录用不了：${explain(e)}`) }
    if (home) upgrade(home.config)
    if (home && old === undefined) old = oldDws(home.logs, log)
    const { config, problems: configProblems, broken } = home ? readConfig(home.config) : { config: emptyConfig(), problems: [], broken: false }
    for (const p of configProblems) log.say(`配置有问题：${inZh(p)}`)
    setting = config.options.language; useLang(forLog('检查时读了设置'))
    for (const b of config.bindings) for (const id of [b.robot?.clientId, b.robot?.corpId, b.owner?.staffId, ...b.access.list.map((p) => p.staffId)]) if (id) log.hideId(id)
    const verify = async (b: Binding): Promise<{ secret: string; hasSecret: boolean; verdict: Verdict | null }> => {
      if (!b.robot) return { secret: '', hasSecret: false, verdict: null }
      let secret: string | null
      try { secret = await readSecret(orca, b.id) } catch (e) { log.say(`读机密存储失败：${explain(e)}`); return { secret: '', hasSecret: true, verdict: { kind: 'unreachable', why: m('worker.secretUnreadable', { why: whyOf(e) }) } } }
      if (!secret) return { secret: '', hasSecret: false, verdict: null }
      log.hideSecret(secret); return { secret, hasSecret: true, verdict: await checkCredentials(config.options.apiBase, b.robot.clientId, secret, log) }
    }
    const [keyring, verified, found] = await Promise.all([canKeep(orca).catch((e: unknown) => { log.say(`查系统密码库失败：${explain(e)}`); return explain(e) }), Promise.all(config.bindings.map(verify)), listBots(config.options.orcaCli, log)])
    bots = found; watcher.start()
    const here = found.ok ? found.bots.filter((x) => !x.server) : [], away = found.ok ? found.bots.length - here.length : 0
    facts.clear(); config.bindings.forEach((b, i) => { if (b.bot) facts.set(b.id, { b, ...verified[i]!, bot: found.ok ? here.find((x) => x.id === b.bot!.id) ?? null : undefined }) })
    await syncLinks(config.options)
    problems = machineProblems({ homeProblem, configProblems, configBroken: broken, configFile: home?.config ?? '', keyring, bots: found })
    spare = config.bindings.flatMap((b, i) => (b.robot && !b.bot && verified[i]!.hasSecret ? [{ id: b.id, robotName: robotName(b) }] : []))
    compose({ checking: false, checkedAt: Date.now(), canKeep: keyring === true, options: config.options, root: home?.root ?? '' })
    if (home && !homeProblem) void ai.open(home) // 不等它：叫 dws 要一会儿，不能拖慢启动
    if (!reached) { reached = true; lookReach(() => true, forLog('插件刚启动'), false) }
    void greet().catch((e: unknown) => log.say(`查钉钉登录时出错：${explain(e)}`))
    log.say(`检查完：${inZh(state.overall.text)}，共 ${here.length} 个 bot${away ? `，另有 ${away} 个在别的电脑上` : ''}。${[...problems.map((p) => `${inZh(p.title)}（${inZh(p.detail)}）`), ...state.rows.flatMap((r) => (r.connection ? [`「${r.botName}」${inZh(r.connection.health.word)}（${inZh(r.connection.health.detail)}${facts.get(r.connection.id)?.verdict?.kind === 'rejected' ? `，${inZh((facts.get(r.connection.id)!.verdict as { why: Text }).why)}` : ''}）`] : []))].join('；') || '没有问题'}`)
  }
  /** 只是改了设置：按新的来，不用再去问钉钉和 Orca。连接多了、少了、换了机器人的，才整个重查。 */
  async function reload(): Promise<void> {
    if (!home) return recheck()
    const { config, problems: bad } = readConfig(home.config), linked = config.bindings.filter((b) => b.bot)
    if (bad.length || linked.length !== facts.size || linked.some((b) => { const f = facts.get(b.id); return f?.b.bot?.id !== b.bot!.id || f.b.robot?.clientId !== b.robot?.clientId })) return recheck()
    for (const b of linked) facts.set(b.id, { ...facts.get(b.id)!, b })
    setting = config.options.language; useLang(forLog('改了设置'))
    await syncLinks(config.options); compose({ options: config.options })
  }
  // ---------- 看护 ----------
  /** bot 们是什么样。连着的变了要整个重查；没连的变了，换一下列表就行。 */
  const looks = (x: Bots, linked: boolean): string => (x.ok ? JSON.stringify(x.bots.filter((y) => !y.server && [...facts.values()].some((f) => f.b.bot?.id === y.id) === linked).map((y) => [y.id, y.name, y.paused]).sort()) : '')
  let looking = false, failed = 0, next = 0, lookedAt = 0, lookFails = 0, soon: NodeJS.Timeout | undefined
  /** bot 新建、暂停、恢复、改名、删掉，Orca 不会告诉插件，要自己看。 */
  async function lookAgain(why: string): Promise<void> {
    if (looking || !alive || state.checking) return
    looking = true; lookedAt = Date.now(); watcher.start()
    try {
      const x = await listBots(state.options.orcaCli, log, 15000, true); if (!alive || state.checking) return
      if (!x.ok) { lookFails++; return } lookFails = 0
      if (!bots.ok || looks(x, true) !== looks(bots, true)) { log.say(`${why}连着的 bot 有变化，重新检查`); await inTurn(recheck) }
      else if (looks(x, false) !== looks(bots, false)) { const n = (y: Bots): number => (y.ok ? y.bots.filter((z) => !z.server).length : 0); log.say(`${why}没连的 bot 有变化：原来共 ${n(bots)} 个，现在 ${n(x)} 个`); bots = x; compose() }
    } catch (e) { log.say(`看 bot 有没有变化时出错：${explain(e)}`) } finally { looking = false }
  }
  /** 界面开着：隔 5 秒看一次。Orca 一直没回应的话就放慢，免得日志里全是它。 */
  const here = (): void => { login.here(); if (Date.now() - lookedAt >= (lookFails ? MINUTE : 4500)) void lookAgain('') }
  /** 文件夹有动静时，Orca 那边可能还没写完，所以隔一会儿再看一次。 */
  const watcher = watchBots(() => { clearTimeout(soon); soon = setTimeout(() => { void lookAgain(forLog('放 bot 的文件夹有动静，')); soon = setTimeout(() => { void lookAgain(forLog('放 bot 的文件夹有动静，')) }, 1500) }, 200) }, log)
  /** 该收消息却没在收的，隔一会儿再试一次，越隔越久。例如刚开机时密码库还没解开。 */
  const guard = setInterval(() => {
    if (!alive || state.checking) return
    if (events.active()) login.here() // 在收本人的事件：哪家登录没了、又多登录了一家，要知道
    const idle = [...facts.values()].filter((f) => f.b.robot && f.hasSecret && f.bot !== null && f.verdict?.kind !== 'rejected' && !links.has(f.b.id)), stuck = idle.length || (facts.size && state.problems.some((p) => p.id === 'bots' || p.id === 'keyring'))
    if (Date.now() - lookedAt > MINUTE / 2) void lookAgain('')
    if (!stuck) { failed = 0; next = 0; return }
    if (Date.now() < next) return
    const wait = Math.min(30, 2 ** failed++); next = Date.now() + wait * MINUTE; log.say(`还有没弄好的（${idle.length} 个连接该收消息但没在收），自动重新检查第 ${failed} 次；还不好，${wait} 分钟后再试`); void inTurn(recheck)
  }, MINUTE); guard.unref?.()
  // 一次只做一件，免得两次保存互相盖掉
  let line: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => { const p = line.then(job); line = p.catch(() => undefined); return p }
  const recheck = async (): Promise<void> => { try { await check() } catch (e) { log.say(`检查时出错：${explain(e)}`); show({ checking: false }) } }
  /** 界面上的每个操作：做完重新检查一遍；出错写日志，并告诉使用者。 */
  /** id：动的是哪个连接，日志里写上它的 bot，好几个连接时才分得清。 */
  /** what 是做的什么，一个短词：日志里写中文，没做成时拼进给人看的那一句。 */
  const act = (what: Msg, job: () => Promise<Done>, then: () => Promise<void> = recheck, id?: unknown): Promise<Done> => inTurn(async () => {
    let done: Done; const whose = id === undefined ? '' : botOf(id)
    try { done = await job() } catch (e) { log.say(`${whose}${inZh(what)}失败：${explain(e)}`); done = { ok: false, message: m('worker.actFailed', { what, why: masked(whyOf(e)) }) } }
    log.say(`${whose}${inZh(what)}：${inZh(done.message)}`)
    if (done.ok) await then()
    return done
  })
  const botOf = (id: unknown): string => { try { const b = load().bindings.find((x) => x.id === id); return b?.bot ? forLog(`「${b.bot.name}」`) : '' } catch (e) { log.say(`查不出动的是哪个连接：${explain(e)}`); return '' } }
  const no = (message: Text): Done => ({ ok: false, message })
  /** 别处来的原话可能带着密钥和编号，先打码；自己的一句不用。 */
  const masked = (x: Text): Text => (typeof x === 'string' ? log.mask(x) : x)
  const load = (): { file: string; bindings: Binding[]; options: Options } => {
    if (!home) throw told('worker.noHome')
    const { config, broken } = readConfig(home.config); if (broken) throw told('worker.configBroken')
    return { file: home.config, ...config }
  }
  /** 连接以前都要过的几关。返回 bot，或者不行的原因。 */
  async function ready(botId: unknown): Promise<{ bot: Bot } | { why: Text }> {
    const bot = bots.ok ? bots.bots.find((x) => x.id === botId) : undefined
    if (!bot) return { why: m('worker.noBot') }
    if (bot.server) return { why: bot.server === OTHER ? m('worker.botAway') : m('worker.botElsewhere', { server: bot.server }) }
    load()
    return await canKeep(orca) ? { bot } : { why: m('worker.noKeyring') }
  }
  /** 把机器人接到 bot 上：先存密钥，再记设置。owner 是核对过的主人，null 是这次没认出来，同一个机器人的话原来是谁还是谁。还是同一个 bot、机器人、主人，名单照旧；换了的话名单清空，写在 note 里。 */
  async function attach(bot: { id: string; name: string }, robot: Omit<Robot, 'userId'>, owner: Binding['owner']): Promise<Done & { note: Text }> {
    const { file, bindings, options } = load(), same = bindings.find((b) => b.robot?.clientId === robot.clientId), old = bindings.find((b) => b.bot?.id === bot.id)
    if (same?.bot && same.bot.id !== bot.id) return { ...no(m('worker.robotTaken', { bot: same.bot.name })), note: '' }
    const b = same ?? old ?? newBinding()
    const samePerson = !!same && (!owner || owner.staffId === same.owner?.staffId), untouched = samePerson && same === old // 名字早就从消息里认出来了，不用「扫码的人」盖掉
    const note: Text = old && !untouched && old.access.list.length ? m(same === old ? 'worker.note.ownerChanged' : 'worker.note.robotChanged') : ''
    if (!same && old) await forget(old.id, options.orcaCli) // 换了机器人，以前的聊天和记录都对不上了
    await keepSecret(orca, b.id, robot.clientSecret); const corpId = robot.corpId || same?.robot?.corpId; if (corpId) log.hideId(corpId) // 手动连接的不知道是哪家，原来存着的照旧
    changeBinding(file, b.id, { robot: { clientId: robot.clientId, ...(robot.name && { name: robot.name }), ...(corpId && { corpId }) }, bot: { id: bot.id, name: bot.name }, ...(!samePerson ? { owner } : owner && { owner: { ...same.owner!, sure: true } }), ...(!samePerson && { access: { list: [] } }) }) // 换了机器人，可能换了组织，主人和名单都要重来
    if (old && old.id !== b.id) { removeBinding(file, old.id); await clearSecret(orca, old.id); await forget(old.id, options.orcaCli) }
    const was: Text = old && old.robot?.clientId !== robot.clientId ? m('worker.attached.replaced', { old: robotName(old) }) : same ? m('worker.attached.same') : ''
    return { ok: true, message: cat(robot.name ? m('worker.attached.named', { bot: bot.name, robot: robot.name }) : m('worker.attached', { bot: bot.name }), was, note && m('worker.attached.note', { note })), note }
  }

  // ---------- 扫码 ----------
  const scanNow = (n: number, patch: Partial<Scan>): void => { if (state.scan?.n === n) show({ scan: { ...state.scan, ...patch } }) }
  const named = (name: string): Log => ({ ...log, say: (s) => log.say(`「${name}」${s}`) }), newScan = (botId: string, botName: string): Scan => ({ n: ++scans, botId, botName, status: 'STARTING', qr: null, expiresAt: 0, message: '', note: '' })
  /** 等扫码的结果。在后台等，不占着别的操作。 */
  async function follow(p: Pending, n: number): Promise<void> {
    const mine = scanning = new AbortController(); let last = 'WAITING'; log.hideSecret(p.ticket.deviceCode); scanUrl = p.ticket.url
    const mylog = named(p.botName), waited = (): string => forLog(p.at ? `等了 ${span(Date.now() - p.at)}` : '等了多久不知道，是上一版出的码'), rest = (): string => forLog(`最后的状态 ${last}，码还有 ${span(p.ticket.expiresAt - Date.now())}过期`)
    const bye = parting = () => mylog.say(`插件要停了，这个码先不问，下次启动接着等：${waited()}，${rest()}`)
    const qr = qrPath(p.ticket.url); scanNow(n, { status: 'WAITING', qr, expiresAt: p.ticket.expiresAt })
    const end = await waitScan(state.options.scanBase, p.ticket, (status, trouble) => { if (status) last = status; scanNow(n, { ...(status && { status, qr: status === 'WAITING' ? qr : null }), message: trouble && m('worker.scan.cantAsk', { why: trouble }) }) }, mine.signal, mylog, undefined, () => mylog.say(`还在等扫码：${waited()}，${rest()}，面板${Date.now() - panelAt < 8000 ? '开着' : '没开着'}`))
    if (!alive) return // 插件在重启：留着没等完的那次，起来后接着等
    if (mine === scanning) { scanning = null; scanUrl = '' }
    if (parting === bye) parting = null
    if (mine.signal.reason === REPLACED) { mylog.say(`扫码结束：这个码没人扫，换新的了，${waited()}`); return }
    const how = forLog(`${end.status}${end.status === 'CANCELLED' ? `（${String(mine.signal.reason)}）` : end.status === 'EXPIRED' ? '（过期了）' : ''}，${waited()}，最后的状态 ${last}`)
    await inTurn(() => finish(p, end, n, last, how))
  }
  async function finish(p: Pending, end: End, n: number, last: string, how: string): Promise<void> {
    let note: Text = '', status: Scan['status'] = end.status, message: Text = end.status === 'ERROR' ? end.why : end.status === 'FAIL' ? m('worker.scan.failed') : ''
    if (end.status === 'EXPIRED' && last === 'APPROVING') { status = 'FAIL'; message = m('worker.scan.approvalTimeout') }
    if (end.status === 'SUCCESS') {
      try {
        // 扫码的可能是来帮忙的管理员，不能谁扫的谁就是主人：和这台电脑的钉钉登录对得上才直接认，别的等主人私聊机器人时再认
        const { corpId, userId, clientId, clientSecret, name } = end.robot, r = await login.whois(corpId, userId, true), yes = r.is === 'me'; named(p.botName).say(`扫码的人是不是主人：${inZh(r.why)}，${yes ? '直接认作主人' : '先不当主人，等主人私聊机器人时再认'}`)
        const done = await attach({ id: p.botId, name: p.botName }, { clientId, clientSecret, name, corpId }, yes ? { staffId: userId, name: SCANNER, boundAt: new Date().toISOString(), sure: true } : null)
        message = done.message; note = done.note; if (!done.ok) status = 'ERROR'
      } catch (e) { log.say(`机器人建好了，但没存下来：${explain(e)}`); status = 'ERROR'; message = m('worker.scan.notSaved', { why: masked(whyOf(e)) }) }
    }
    try { await clearPending(orca) } catch (e) { log.say(`清掉等扫码的记录失败：${explain(e)}`) }
    named(p.botName).say(`扫码结束：${how}${message && `，${inZh(message)}`}`)
    if (end.status === 'SUCCESS') { await recheck(); if (status === 'SUCCESS') lookReach((b) => b.bot?.id === p.botId, forLog('刚扫码连上'), true) }
    scanNow(n, { status, ...(status !== 'EXPIRED' && { qr: null }), message, note }) // 过期的码留着，界面上淡淡地垫在「换一个新的码」下面
    // 成了，人也没在看那一屏：列表里已经看得到，不用再留着。清掉过东西的要留着，让人看到
    if (state.scan?.n === n && status === 'SUCCESS' && !note && !(state.view.at === 'connect' && state.view.botId === p.botId)) show({ scan: null })
  }
  async function connectScan(botId: string): Promise<Done> {
    const old = state.scan, bot = bots.ok ? bots.bots.find((x) => x.id === botId) : undefined, look: Partial<State> = { view: { at: 'connect', botId } }
    if (old && (old.status === 'STARTING' || (scanning && old.status !== 'WAITING'))) { if (old.botId === botId) { show(look); return { ok: true, message: '' } } return no(m('worker.scan.busy', { bot: old.botName })) }
    scanning?.abort(REPLACED); scanning = null // 还没人扫的码，直接换掉
    const s = newScan(botId, bot?.name ?? ''); show({ ...look, scan: s })
    const began = Date.now(), done = await act(m('worker.what.scan'), async () => {
      const r = await ready(botId); if ('why' in r) return no(r.why)
      const { options } = load(); show({ options })
      const ticket = await beginScan(options.scanBase, r.bot.name, named(r.bot.name)), p: Pending = { botId: r.bot.id, botName: r.bot.name, ticket, at: Date.now() }
      if (state.scan?.n !== s.n) { named(r.bot.name).say(`扫码结束：码刚出来，人已经取消了，等了 ${span(Date.now() - began)}`); return no(m('worker.scan.cancelled')) }
      try { await keepPending(orca, p) } catch (e) { log.say(`没存下等扫码的记录，插件重启就接不上这一次：${explain(e)}`) }
      void follow(p, s.n).catch((e: unknown) => { log.say(`等扫码时出错：${explain(e)}`); scanNow(s.n, { status: 'ERROR', qr: null, message: m('worker.scan.crashed') }) })
      return { ok: true, message: m('worker.scan.ready', { bot: r.bot.name }) }
    }, async () => {})
    if (!done.ok) scanNow(s.n, { status: 'ERROR', message: done.message }); return done
  }
  // ---------- 本机网页 ----------
  const fields = (Object.keys(FIELDS) as (keyof Options)[]).flatMap((key): FieldView[] => { const f = FIELDS[key]; return f.inPanel && 'min' in f ? [{ key, label: f.label, note: f.note, unit: f.unit ?? '', def: f.def as number, min: f.min, max: f.max }] : [] })
  const web = createWeb({ dir: path.join(HERE, 'src', 'ui'), log, version: state.version, state: () => { here(); return { v: version, body: { state, fields } } }, act: (name, input) => (Object.hasOwn(onWeb, name) ? onWeb[name as keyof typeof onWeb](input as never) : undefined) })
  const opened = async (url: string, what: string): Promise<Opened> => (await openUrl(url, what, log) ? { ok: true, message: m('worker.opened') } : { ok: false, message: m('worker.notOpened'), url })

  const connection = (id: unknown): { file: string; b: Binding } => {
    const { file, bindings } = load(), b = bindings.find((x) => x.id === id); if (!b) throw told('worker.connectionGone'); return { file, b }
  }
  type Run<T> = { [K in keyof T]: (input: T[K] extends { input: infer I } ? I : undefined) => Promise<T[K] extends { output: infer O } ? O : never> }
  const both: Run<Actions> = {
    'check.run': () => act(m('worker.what.retry'), async () => { for (const { link } of links.values()) link.retry(); return { ok: true, message: m('worker.retried') } }),
    'connection.remove': (input) => act(m('worker.what.disconnect'), async () => {
      const { file, b } = connection(input?.id), { options } = load(); removeBinding(file, b.id); await clearSecret(orca, b.id); await forget(b.id, options.orcaCli) // 先去掉设置：万一后面删不掉，也不会再用它
      return { ok: true, message: b.bot ? m('worker.disconnectedBot', { bot: b.bot.name }) : m('worker.disconnected') }
    }),
    'event.mode': async (input) => {
      if (!isMode(input?.mode)) return no(m('worker.noMode')); if (input.mode === 'off') return events.choose('off', null)
      const { bot } = events.now(), b = bot?.id === input.botId ? bot : bots.ok ? bots.bots.find((x) => x.id === input.botId && !x.server) : undefined; return events.choose(input.mode, b ? { id: b.id, name: b.name } : null, input.agreed === true) // 切回时用的还是原来的 bot，列表没查到也要停得下来
    },
    'ai.set': (input) => (typeof input?.install === 'boolean' ? act(m(input.install ? 'worker.what.aiInstall' : 'worker.what.aiRemove'), async () => { const bad = await ai.set(input.install); return bad ? no(m('worker.ai.partly', { bad })) : { ok: true, message: m(input.install ? 'worker.ai.installed' : 'worker.ai.removed') } }, async () => compose()) : Promise.resolve(no(m('worker.noChoice')))),
    'tool.remove': (input) => act(m('worker.what.dwsRemove'), async () => {
      const one = input?.which === 'mine' ? tool().mine : input?.which === 'old' ? tool().old : null; if (!one) return no(m('worker.dws.gone'))
      if (one.used && events.now().mode !== 'off') return no(m('worker.dws.inUse', { mode: m('mode.off') }))
      const bad = removeDws(one.place, log); if (bad) return no(m('worker.dws.notRemoved', { why: bad })); await login.look(); void ai.sync(); return { ok: true, message: m('worker.dws.removed') }
    }, async () => compose()),
    'tool.keep': () => act(m('worker.what.dwsKeep'), async () => { if (home) writeFileSync(home.keptDws, '', { mode: 0o600 }); return { ok: true, message: '' } }, async () => compose()),
    'login.prefer': (input) => act(m('worker.what.prefer'), () => login.prefer(String(input?.key ?? '')), async () => {}),
    'company.watch': (input) => (typeof input?.key === 'string' && typeof input.on === 'boolean' ? act(m('worker.what.watch'), () => events.watch(input.key, input.on), async () => compose()) : Promise.resolve(no(m('worker.noSwitch')))),
    'company.retry': async (input) => events.retry(String(input?.key ?? '')),
    'login.out': (input) => act(m('worker.what.signOut'), async () => { const d = await login.leave(typeof input?.key === 'string' ? input.key : ''); if (d.ok && !login.now().who) { show({ view: { at: 'login' } }); begin() } return d }, async () => {}),
    /** 换界面语言：auto 是跟随 Orca。马上生效，正显示着的状态和错误跟着换。 */
    'lang.set': (input) => (isLanguage(input?.language) ? act(m('worker.what.language'), async () => { changeOptions(load().file, { language: input.language === 'auto' ? undefined : input.language }); return { ok: true, message: m('worker.saved') } }, reload) : Promise.resolve(no(m('worker.noChoice'))))
  }
  const onPanel: Run<PanelActions> = {
    'state.get': async () => state,
    'panel.here': async (input) => {
      panelAt = Date.now(); const tag = typeof input?.locale === 'string' ? input.locale.trim().slice(0, 40) : ''
      // 面板每次开着都报 Orca 的界面语言：记下来，状态栏和本机网页在面板关着时也照它
      if (tag && (tag !== orcaLocale || upgraded)) { orcaLocale = tag; upgraded = false; if (home) keepLocale(home.locale, tag, log); if (useLang(forLog('面板报来 Orca 的界面语言'))) { if (state.checking) show({}); else compose() } }
      here(); begin(); return null
    },
    'view.set': async (v) => {
      const s = state.scan, was = state.view.at === 'connect'; if (s && scanning && was !== (v?.at === 'connect')) named(s.botName).say(was ? '离开了二维码那一屏，还在后台等扫码' : '回到二维码那一屏')
      show({ view: v?.at === 'connect' && typeof v.botId === 'string' ? { at: 'connect', botId: v.botId } : v?.at === 'login' ? { at: 'login' } : { at: 'list' } }); return null
    },
    'connect.scan': (input) => connectScan(String(input?.botId ?? '')),
    'connect.cancel': async () => {
      const going = !!scanning || state.scan?.status === 'STARTING'; show({ scan: null, view: { at: 'list' } }); scanning?.abort(forLog('取消了')) // 已经有结果的，只是收起来
      return { ok: true, message: going ? m('worker.cancelledWait') : '' }
    },
    'web.open': async (input) => {
      const where = Object.fromEntries(Object.entries({ tab: input?.tab, bot: input?.bot }).filter((x): x is [string, string] => typeof x[1] === 'string' && /^[\w-]{1,40}$/.test(x[1])))
      try { return await opened(await web.link(where), forLog('本机网页')) } catch (e) { log.say(`本机网页开不了：${explain(e)}`); return no(m('worker.web.failed')) }
    },
    'scan.open': async () => (scanUrl ? opened(scanUrl, forLog('扫码网页')) : no(m('worker.codeDead'))),
    'login.start': async (i) => { show({ view: { at: 'login' } }); login.start(i?.web === true, i?.agreed === true); return { ok: true, message: '' } },
    'login.close': async () => { greeted = true; login.close(); show({ view: { at: 'list' } }); return null },
    'login.open': async () => { const url = login.link(); return url ? opened(url, forLog('登录网页')) : no(m('worker.codeDead')) }
  }
  const onWeb: Run<Actions & WebActions> = {
    ...both,
    'connect.manual': (input) => {
      const clientId = String(input?.clientId ?? '').trim(), clientSecret = String(input?.clientSecret ?? '').trim(); log.hideSecret(clientSecret); log.hideId(clientId)
      return act(m('worker.what.manual'), async () => {
        if (!clientId || !clientSecret) return no(m('worker.manual.empty'))
        if (/\s/.test(clientId + clientSecret) || clientSecret.length < 8) return no(m('worker.manual.odd'))
        const r = await ready(input.botId); if ('why' in r) return no(r.why)
        const v = await checkCredentials(load().options.apiBase, clientId, clientSecret, log)
        if (v.kind === 'rejected') return no(m('worker.manual.rejected', { why: v.why }))
        const d = await attach(r.bot, { clientId, clientSecret, name: '', corpId: '' }, null)
        return d.ok && v.kind !== 'ok' ? { ok: true, message: m('worker.manual.unverified', { done: d.message, why: v.why }) } : d
      })
    },
    'connect.spare': (input) => act(m('worker.what.spare'), async () => {
      const r = await ready(input?.botId); if ('why' in r) return no(r.why)
      const b = load().bindings.find((x) => x.id === input.id && x.robot && !x.bot), clientSecret = b && await readSecret(orca, b.id)
      return b && clientSecret ? attach(r.bot, { clientId: b.robot!.clientId, clientSecret, name: b.robot!.name ?? '', corpId: b.robot!.corpId ?? '' }, null) : no(m('worker.spareGone'))
    }),
    'connection.save': (input) => act(m('worker.what.saveConnection'), async () => {
      const { file, b } = connection(input?.id), files = input.files as Files; if (typeof files !== 'string' || !Object.hasOwn(FILES, files)) return no(m('worker.noChoice'))
      changeBinding(file, b.id, { access: { files } }); return { ok: true, message: m('worker.saved') }
    }, reload, input?.id),
    'person.add': (input) => act(m('worker.what.personAdd'), async () => {
      const { file, b } = connection(input?.id), p = links.get(b.id)?.link.status().strangers.find((x) => keyFor(x.staffId) === input.key); if (!p) return no(m('worker.person.notFound'))
      if (!b.access.list.some((x) => x.staffId === p.staffId)) changeBinding(file, b.id, { access: { list: [...b.access.list, { staffId: p.staffId, name: p.name }] } })
      return { ok: true, message: m('worker.person.added', { name: p.name }) }
    }, reload, input?.id),
    'person.remove': (input) => act(m('worker.what.personRemove'), async () => {
      const { file, b } = connection(input?.id), p = b.access.list.find((x) => keyFor(x.staffId) === input.key); if (!p) return no(m('worker.person.notListed'))
      changeBinding(file, b.id, { access: { list: b.access.list.filter((x) => x !== p) } }); return { ok: true, message: m('worker.person.removed', { name: p.name }) }
    }, reload, input?.id),
    'reach.read': async (input) => {
      const l = [...facts.values()].map((f) => f.b).filter((b) => input?.id === undefined || b.id === input.id); if (!l.length) return input?.id === undefined ? { ok: true, message: '' } : no(m('worker.connectionGone'))
      lookReach((b) => l.some((x) => x.id === b.id), forLog(input?.id === undefined ? '打开了设置' : '点了刷新'), input?.id !== undefined); return { ok: true, message: '' }
    },
    'owner.code': (input) => act(m('worker.what.ownerCode'), async () => {
      const { b } = connection(input?.id), link = links.get(b.id)?.link; if (b.owner) return no(m('worker.owner.known'))
      if (!link) return no(m('worker.owner.notListening')); link.ask(); return { ok: true, message: m('worker.owner.ready') }
    }, async () => compose(), input?.id),
    'issues.clear': () => act(m('worker.what.issuesClear'), async () => { issues.clear(); return { ok: true, message: m('worker.issuesCleared') } }, async () => compose()),
    'event.set': (input) => (isKind(input?.id) && typeof input.on === 'boolean' ? Promise.resolve(events.set(input.id, input.on)).finally(place) : Promise.resolve(no(m('worker.noSwitch')))),
    /** 全部删掉，像刚装上一样。只删自己的那几样，不动文件夹里别的东西。 */
    'wipe.all': (input) => act(m('worker.what.wipe'), async () => {
      if (input?.agreed !== true) return no(m('worker.wipe.notAgreed'))
      if (!home) return no(m('worker.wipe.noHome'))
      scanning?.abort(forLog('全部删除'))
      const { config, broken } = readConfig(home.config), dirs = existsSync(home.data) ? readdirSync(home.data) : [], ids = new Set([...config.bindings.map((b) => b.id), ...links.keys(), ...facts.keys(), ...dirs]), left = new Map<string, Msg>()
      const tryIt = async (what: Msg, job: () => unknown): Promise<void> => { try { await job() } catch (e) { log.say(`${inZh(what)}没删成：${explain(e)}`); left.set(what.k, what) } }
      for (const id of ids) { await tryIt(m('worker.wipe.item.record'), () => forget(id, config.options.orcaCli)); await tryIt(m('worker.wipe.item.secret'), () => clearSecret(orca, id)) }
      await tryIt(m('worker.wipe.item.personal'), () => events.wipe(input.personal === true)); await tryIt(m('worker.wipe.item.skill'), () => ai.forget()); await tryIt(m('worker.wipe.item.pending'), () => clearPending(orca)); await tryIt(m('worker.wipe.item.config'), () => { for (const f of [home!.config, home!.run, home!.issues, home!.reach, home!.shield, home!.keptDws]) rmSync(f, { recursive: true, force: true }); reach.forget() }); await tryIt(m('worker.wipe.item.data'), () => rmSync(home!.data, { recursive: true, force: true }))
      await tryIt(m('worker.wipe.item.logs'), () => { for (const f of readdirSync(home!.logs)) if (/^\d{4}-\d\d-\d\d\.log$/.test(f)) rmSync(path.join(home!.logs, f)) }); issues.reset(); show({ scan: null, view: { at: 'list' } })
      if (left.size) return no(m('worker.wipe.left', { items: list([...left.values()]) }))
      setting = 'auto'; useLang(forLog('全部删除以后，设置回到跟随 Orca')) // Orca 的界面语言不是使用者的设置，留着
      return { ok: true, message: m(broken ? 'worker.wipe.doneBroken' : 'worker.wipe.done') }
    }),
    'options.save': (input) => act(m('worker.what.saveOptions'), async () => {
      const next: Partial<Record<keyof Options, unknown>> = {}
      for (const [k, v] of Object.entries(input?.values ?? {})) {
        if (!isOption(k) || !FIELDS[k].inPanel) return no(m('worker.option.unknown', { key: k }))
        const s = String(v).trim(); if (!s) { next[k] = undefined; continue } // 留空就是用默认值
        const val = typeof FIELDS[k].def === 'number' ? Number(s) : s, why = optionProblem(k, val)
        if (why) return no(m('worker.option.bad', { label: FIELDS[k].label, why }))
        next[k] = val === FIELDS[k].def ? undefined : val
      }
      changeOptions(load().file, next); return { ok: true, message: m('worker.saved') }
    }, reload)
  }
  for (const [name, run] of Object.entries({ ...both, ...onPanel })) orca.panels.handle(name as keyof (Actions & PanelActions), run as never)
  orca.commands.register('check', async () => { await both['check.run'](undefined); return say(m('worker.cmd.check', { text: state.overall.text })) })
  /** 打开右边的「钉钉」面板。插件自己没有这个本事，要请 Orca 的命令来开。 */
  orca.commands.register('open', async () => {
    // 刚启动、第一次检查还没做完时，state 里还是默认值，会叫错 Orca，所以直接读设置
    let custom: string; try { custom = load().options.orcaCli } catch (e) { log.say(`打开面板失败：${explain(e)}`); return say(m('worker.cmd.loadFailed', { why: whyOf(e) })) }
    const o = { custom, log, timeoutMs: 15000 }
    // 从不同地方装的，插件的全名不一样，所以先问 Orca
    const mine = await ask(['plugin', 'list'], forLog('查插件的全名'), o, ({ plugins }) => { const all = (Array.isArray(plugins) ? plugins : []) as { pluginKey?: unknown; status?: unknown }[], keys = all.filter((p) => /(^|[./])dingtalk$/.test(String(p.pluginKey))); const p = keys.find((x) => x.status === 'running') ?? keys[0]; if (!p) throw told('orca.notListed'); return String(p.pluginKey) })
    const r = mine.ok ? await ask(['plugin', 'open', mine.value, '--panel', 'main'], forLog('打开面板'), o, () => true) : mine
    return say(r.ok ? state.overall.text : /no_workspace/.test(inZh(r.why)) ? m('worker.cmd.noWorkspace') : m('worker.cmd.failed', { why: r.why }))
  })
  /** 上次没等完的扫码：没过期就接着等。 */
  async function resume(): Promise<void> {
    let p: Pending | null = null
    try { p = await readPending(orca) } catch (e) { log.say(`读等扫码的记录失败：${explain(e)}`) }
    if (!p) return
    log.hideSecret(p.ticket.deviceCode); named(p.botName).say(`上次有一次扫码没等完，${Date.now() < p.ticket.expiresAt ? '接着等' : '已经过期'}`)
    const s = newScan(p.botId, p.botName); show({ scan: s }); void follow(p, s.n).catch((e: unknown) => { log.say(`等扫码时出错：${explain(e)}`) })
  }
  // 不等它：Orca 要求启动很快完成
  inTurn(async () => { await check(); await resume() }).catch((e: unknown) => { log.say(`启动检查出错：${explain(e)}`); show({ checking: false }) })
}
