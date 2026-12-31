// 同时登录几家公司：每家一份 events.ts，各自监听、各自补、各自存；一家停了不碍着别家。
// 这里管几家共同的事：整台电脑是哪种模式、哪家的开关关着、同一条消息两家都来时只留一份，再把几家的情况合起来给界面。
import { existsSync, readFileSync, rmSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { ALL, createEvents, isKind, isMode, kindName, misread, modeName, NOTHING, type Events, type Halt, type Kind, type Mode } from './events'
import { allFailed } from './checks'
import type { Trouble } from './issues'
import { explain } from './log'
import type { Entry } from './login'
import type { Company, Done, EventRow } from './protocol'
import { createOnce } from './once'
import { match, type Chat } from './same'
import type { Local } from './query'
import { createAsleep } from './store/asleep'
import type { Topic } from './store/find'
import { writePrivate } from './store/files'
import { hasInbox, inboxDir, inboxRoot, switchOff, type Msg } from './store/inbox'
import { forLog, inZh, list, m, semi, type Text } from './text'
import path from 'node:path'
type Bot = { id: string; name: string }
/** 整台电脑的。bot 在默认模式里也留着，是最近一次选的；auto 是主人确认过全自动的那几家，别家只提醒；off 是主人关掉的公司；shut 是主人关掉的那几种事件。 */
type Set0 = { version: 1; mode: Mode; bot: Bot | null; auto: string[]; off: string[]; shut: Kind[] }
const EMPTY: Set0 = { version: 1, mode: 'off', bot: null, auto: [], off: [], shut: [] }
type One = { e: Entry; here: boolean; ev: Events }
type Pass = Parameters<typeof createEvents>[0]
/** 对登录名单的原因之一：插件刚启动。只进日志；settle 里照它认是不是头一次。 */
const START = forLog('插件刚启动')

export function createCompanies(o: Omit<Pass, 'usable' | 'shut' | 'gone' | 'org' | 'twin' | 'already' | 'told' | 'profile' | 'letter' | 'titled'> & { /** 整台电脑的模式存在哪。 */ file: () => string }) {
  const { log } = o, live = new Map<string, One>(), once = createOnce(), asleep = createAsleep(o.log); let set: Set0 | null = null, dead = false, /** 登录名单说的那几家。 */ told: Entry[] = [], said = ''
  const cfg = (): Set0 => set ?? EMPTY, here = (): One[] => [...live.values()].filter((x) => x.here), good = (): One[] => here().filter((x) => x.e.state === 'ok'), on = (): One[] => good().filter((x) => !cfg().off.includes(x.e.key))
  /** label 是写进日志的叫法；给人看的用 of：哪一家，后面跟着它的那一句。 */
  const several = (): boolean => here().length > 1, label = (x: One): string => forLog(`「${x.e.label}」`), of = (x: One, text: Text): Text => m('companies.of', { org: x.e.label, text })
  /** 默认的那一家在前面：只能写一家的地方用它的。 */
  const first = (l: One[]): One | undefined => l.find((x) => x.e.current) ?? l[0]
  let line: Promise<unknown> = Promise.resolve()
  const turn = <T>(what: string, job: () => Promise<T>): Promise<T | undefined> => { const p = line.then(job).catch((e: unknown) => { log.say(`${what}时出错：${explain(e)}`); return undefined }); line = p; return p }
  function save(x: Partial<Set0>): void { set = { ...cfg(), ...x }; try { writePrivate(o.file(), JSON.stringify(set, null, 2) + '\n') } catch (e) { log.say(`整台电脑的模式没存下来，重开插件以后会照上一次存的来：${explain(e)}`) } }
  // ---------- 整台电脑的模式从哪来 ----------
  function saved(): Set0 | null {
    const f = o.file(); if (!existsSync(f)) return null
    const x = JSON.parse(readFileSync(f, 'utf8')) as Partial<Set0>, texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((y): y is string => typeof y === 'string') : []); if (!isMode(x.mode)) throw new Error(forLog(`里面没有模式：${f}`))
    const bot = x.bot && typeof x.bot.id === 'string' && x.bot.id ? { id: x.bot.id, name: String(x.bot.name ?? '') } : null
    return { version: 1, mode: bot ? x.mode : 'off', bot, auto: texts(x.auto), off: texts(x.off), shut: texts(x.shut).filter(isKind) }
  }
  /** 0.3.4 和以前，模式记在每个账号自己的数据库里。头一次用这一版：从登录着的账号里读，先看默认的那一家，它没开再看别家。有一家读不出来就不存，下次再读。 */
  async function learn(all: Entry[]): Promise<void> {
    try { const x = saved(); if (x) { set = x; log.say(`整台电脑的模式：${inZh(modeName(x.mode))}${x.mode !== 'off' ? `，交给「${x.bot!.name}」` : ''}${x.off.length ? `，主人关掉了 ${x.off.length} 家` : ''}`); return } } catch (e) { log.say(`整台电脑的模式读不出来，改从各账号的记录里找：${explain(e)}`) }
    const { DatabaseSync: Database } = await import('node:sqlite'); let got: Set0 | null = null, bad = false, from = ''; const auto: string[] = []
    for (const e of [...all].sort((a, b) => Number(b.current) - Number(a.current))) {
      const dir = inboxDir(e.corpId, e.userId); if (!hasInbox(dir)) continue; let db: DatabaseSync | null = null
      try {
        db = new Database(path.join(dir, 'inbox.db'), { readOnly: true }); const m = new Map((db.prepare('SELECT k,v FROM meta').all() as { k: string; v: string }[]).map((r) => [r.k, r.v])), mode = m.get('mode'), b = JSON.parse(m.get('bot') || 'null') as Bot | null
        if (!isMode(mode) || mode === 'off' || !b?.id) continue; if (mode === 'auto') auto.push(e.key); if (got) continue; const kinds = m.get('kinds'); from = e.label
        got = { ...EMPTY, mode, bot: { id: b.id, name: b.name }, shut: kinds ? ALL.filter((k) => !kinds.split(',').includes(k) && !(k === 'mail' && misread((x) => m.get(x)))) : [] }
      } catch (x) { bad = true; log.say(`「${e.label}」的记录读不出来，不知道它原来是哪种模式：${explain(x)}`) } finally { db?.close() }
    }
    set = { ...(got ?? EMPTY), auto: got?.mode === 'auto' ? auto : [] }; log.say(`头一次用一份整台电脑的模式：${got ? `照「${from}」原来的，${inZh(modeName(got.mode))}，交给「${got.bot!.name}」` : '登录着的账号都没开过，先用默认'}${bad ? '。有一家没读出来，先不存，下次启动再读' : ''}`); if (!bad) save({})
  }
  // ---------- 哪家该收 ----------
  function add(e: Entry): One {
    const key = e.key, me = (): One => live.get(key)!, tag = (): string => (several() ? forLog(`〔${me().e.label}〕`) : ''), mylog = { ...log, say: (s: string) => log.say(tag() + s) }
    const { file: _file, ...rest } = o, x: One = { e, here: true, ev: createEvents({ ...rest, log: mylog, usable: () => me().here && me().e.state === 'ok', shut: () => cfg().shut, gone: () => { void gone() }, org: () => (several() ? me().e.label : ''), letter, titled: () => { for (const y of live.values()) y.ev.botsChanged() }, twin: (m) => twin(key, m), told: (m) => asleep.told(m, me().e.name, [...live.values()].map((y) => y.ev.dir()).filter(Boolean)), already: (what, at) => { const k = once.first(key, what, at); return k && label(live.get(k)!) }, profile: () => { const { org, name } = me().e; return several() && /^[^"'`$\\:!\s]+$/.test(org) && /^[^"'`$\\:!]+$/.test(name) ? `${org}:${name}` : '' } }) }
    live.set(key, x); return x
  }
  /** 同一条私聊可能从两家的登录各来一次：别家存过的，不再存，也不再提醒。编号不同、只是人和内容一样的，也先这么算，每次都记一句，等弄清钉钉怎么分再说。 */
  function twin(key: string, m: Msg): string {
    for (const x of live.values()) {
      if (x.e.key === key) continue; const r = x.ev.has(m); if (!r) continue; if (m.me && !r.gap) x.ev.met(m.id)
      return forLog(r.gap ? `和${label(x)}已经收到的一条私聊算作同一条：编号不同，发的人和内容一样，相差 ${r.gap}ms。不再存，也不再提醒` : `${label(x)}已经收到同一条（编号一样），不再存，也不再提醒`)
    } return ''
  }
  /** 「邮箱助手」的一条私聊和邮件对一对，几家合在一起看：邮件常常是从另一家来的。对上了就记着，一封信只抵一条私聊。 */
  function letter(c: Chat): { hit: boolean; says: string } {
    const all = here().flatMap((x) => { try { return x.ev.letters(c.at).map((l) => ({ ...l, x })) } catch (e) { log.say(`${label(x)}收到的邮件没查成，先当没有：${explain(e)}`); return [] } }), used = new Set(all.filter((l) => l.chat && l.chat !== c.id).map((l) => l.id)), { hit, why } = match(c, all.filter((l) => !used.has(l.id))); if (!hit) return { hit: false, says: why }
    hit.x.ev.claim(hit.id, c.id); const ms = c.at - hit.at; return { hit: true, says: forLog(`${label(hit.x)}的一封邮件是同一封（按标题，相差 ${Math.abs(ms) / 1000} 秒，${ms < 0 ? '私聊' : '邮件'}先到）`) }
  }
  /** 照登录名单和整台电脑的模式，让每一家该收的收、该停的停。why 是这次为什么来对。 */
  async function settle(why: string): Promise<void> {
    if (dead) return; const all = told; if (!set && all.length) await learn(all); if (dead) return; const started = new Set<string>()
    for (const e of all) { const x = live.get(e.key); if (!x) { add(e); started.add(e.key) } else { if (!x.here) started.add(e.key); x.e = e; x.here = true } }
    for (const x of live.values()) x.here = all.some((e) => e.key === x.e.key)
    await Promise.all([...live.values()].map((x) => {
      const { e, ev } = x, w = { corpId: e.corpId, userId: e.userId, name: e.name, org: e.org }, c = cfg()
      if (!x.here) return ev.account(null, null, leaving.get(e.key) ?? forLog('它不在登录名单里了，是在别处退出的')); leaving.delete(e.key)
      if (e.state !== 'ok') return ev.account(w, null, forLog('这一家的登录过期了，要重新扫码')); if (c.mode === 'off' || !c.bot) return ev.account(w, null, forLog('现在是静默模式')); if (c.off.includes(e.key)) return ev.account(w, null, forLog('这一家的开关关着'))
      const mode = c.mode === 'auto' && !c.auto.includes(e.key) ? 'copilot' as const : c.mode; if (c.mode !== mode && ev.mode() === 'off') log.say(`${label(x)}先只提醒，不替主人发话：确认全自动的时候还没有这一家`)
      return ev.account(w, { mode, bot: c.bot }, started.has(e.key) || why !== START ? why : forLog('登录名单有变化'))
    })); o.changed()
  }
  /** 人点了退出的，停下的原因照这个写。 */
  const leaving = new Map<string, string>()
  let going = false; const gone = (): Promise<unknown> => { if (going) return line; going = true; return turn(forLog('bot 没了，停止监听'), async () => { save({ mode: 'off', auto: [] }); await Promise.all([...live.values()].map((x) => x.ev.gone())) }).finally(() => { going = false; o.changed(); o.moved() }) }
  const no = (message: Text): Done => ({ ok: false, message })
  /** 几家各做各的，合成一句回给人：都一样就说默认那家的，没成的点名。 */
  function sum(l: { x: One; d: Done }[]): Done {
    const ok = l.filter((y) => y.d.ok), bad = l.filter((y) => !y.d.ok), lead = l.find((y) => y.x.e.current && y.d.ok) ?? ok[0]; if (l.length === 1) return l[0]!.d; if (!lead) return no(semi(bad.map((y) => of(y.x, y.d.message))))
    const parts = [lead.d.message, ...bad.map((y): Text => m('companies.failedOne', { org: y.x.e.label, why: y.d.message }))].filter((s) => inZh(s)); return { ok: true, message: parts.length > 1 ? semi(parts) : parts[0] ?? '' }
  }
  const rowsOf = (x: One): EventRow[] => x.ev.rows()
  return {
    /** 每次查清楚登录着哪几家，都来说一声。 */
    signed(all: Entry[]): void {
      told = all; const sig = JSON.stringify(all.map((e) => [e.key, e.label, e.current, e.state])), again = sig === said; if (again && !here().some((x) => x.ev.bad())) return
      const why = !said ? START : forLog(again ? '上次没开成，再试' : '刚登录'); said = sig; void turn(forLog('对登录名单'), () => settle(why))
    },
    /** 八种事件，几家合着看：有一家没开成就说没开成，写明是哪家。整个停了的那一家写在它自己的行上，不算进来，除非都停了。 */
    rows(): EventRow[] {
      const l = on(); if (l.length < 2) return l[0] ? rowsOf(l[0]) : first(here()) ? rowsOf(first(here())!) : NOTHING; const every = l.map((x) => ({ x, r: rowsOf(x) })), up = every.filter((y) => !y.x.ev.bad() && !allFailed(y.r)), all = up.length ? up : every
      return ALL.map((id, i) => { const each = all.map(({ x, r }) => ({ x, r: r[i]! })), bad = each.filter((y) => y.r.status === 'failed'), has = (s: EventRow['status']): boolean => each.some((y) => y.r.status === s); return { id, on: each.some((y) => y.r.on), status: bad.length ? 'failed' : has('opening') ? 'opening' : has('on') ? 'on' : 'off', why: bad.length ? semi(bad.map((y) => of(y.x, y.r.why))) : '', lastAt: Math.max(...each.map((y) => y.r.lastAt)) } })
    },
    /** 每家一行，给界面。 */
    list(): Company[] {
      const c = cfg(); return here().map((x): Company => {
        const { e, ev } = x, rows = rowsOf(x), off = c.off.includes(e.key), h = ev.now().halt, base = { key: e.key, org: e.label, name: e.name, current: e.current, expired: e.state !== 'ok', until: e.until, watch: !off, quiet: c.mode === 'auto' && ev.mode() === 'copilot', events: rows }
        const s = (state: Company['state'], why: Text = '', act: Company['act'] = ''): Company => ({ ...base, state, why, act }); if (e.state !== 'ok') return s('stopped', m('companies.expired'), 'login'); if (c.mode === 'off' || off) return s('off')
        if (ev.bad()) return s('stopped', ev.bad(), 'retry'); if (allFailed(rows)) return s('stopped', rows.find((r) => r.status === 'failed')!.why, 'retry'); const bad = rows.filter((r) => r.status === 'failed')
        if (h && ['auth', 'denied', 'self'].includes(h.why)) return s('on', h.why === 'self' ? m('events.remindOnly.self') : h.why === 'auth' ? m('companies.remindOnly.auth') : m('companies.remindOnly.denied')); if (bad.length) return s('on', m('companies.kindsFailed', { kinds: list(bad.map((r) => kindName(r.id))), why: bad[0]!.why }), 'retry')
        return s(rows.some((r) => r.status === 'opening') || (ev.mode() === 'off') ? 'opening' : 'on')
      })
    },
    /** 该收的一种都没收着的有几家；全都这样才算整个停了。 */
    health(): { dead: boolean; stopped: number; expired: number } { const l = on(), d = l.filter((x) => x.ev.bad() || allFailed(rowsOf(x))).length; return { dead: l.length > 0 && d === l.length, stopped: d, expired: here().filter((x) => x.e.state !== 'ok').length } },
    place: (): string => (existsSync(inboxRoot()) ? inboxRoot() : ''), active: (): boolean => cfg().mode !== 'off' || here().some((x) => x.ev.active()),
    settled: async (): Promise<boolean> => { await line; return (await Promise.all([...live.values()].map((x) => x.ev.settled()))).some(Boolean) },
    /** bot 来查时，每家各是什么情况，默认的在前面。 */
    local: (t: Topic): Local[] => [...here()].sort((a, b) => Number(b.e.current) - Number(a.e.current)).map((x) => ({ ...x.ev.local(t), company: x.e.label, name: x.e.org, out: x.e.state !== 'ok' })),
    troubles(): Trouble[] { const many = several(); return here().flatMap((x) => x.ev.troubles().map((t) => (many ? { ...t, key: `${x.e.key}.${t.key}`, msg: of(x, t.msg) } : t))) },
    /** 整台电脑是哪种模式，交给哪个 bot；last 是最近一次选的 bot。只有一家停着时，写在那一家的行上，不算整个停了。 */
    now(): { mode: Mode; bot: Bot | null; last: string; halt: Halt | null } {
      const c = cfg(), l = on(), each = (l.length ? l : here()).map((x) => ({ x, n: x.ev.now() })), lead = each.find((y) => y.x.e.current) ?? each[0], halts = each.map((y) => y.n.halt), whole = halts.find((h) => h && ['paused', 'gone', 'choose'].includes(h.why)) ?? (each.length && halts.every(Boolean) ? halts[0] : null) ?? null
      return { mode: c.mode, bot: c.mode === 'off' || !c.bot ? null : lead?.n.bot ?? c.bot, last: c.bot?.id ?? lead?.n.last ?? '', halt: whole }
    },
    /** 换模式。整台电脑一起换。 */
    async choose(to: Mode, b: Bot | null, agreed = false): Promise<Done> {
      if (to !== 'auto') for (const x of live.values()) x.ev.quiet(); if (!good().length) return no(m('events.signInFirst'))
      const r = await turn(forLog('换模式'), async (): Promise<Done> => {
        const was = cfg(), l = to === 'off' ? good() : on(); if (!l.length) return no(m('companies.allOff')); if (to !== 'off' && !b) return sum(await Promise.all(l.map(async (x) => ({ x, d: await x.ev.choose(to, b, agreed) }))))
        const go = to === 'auto' && !agreed && was.mode === 'auto' ? l.filter((x) => x.ev.mode() === 'auto') : l; if (to === 'auto' && !agreed && was.mode !== 'auto') return no(m('events.confirmAuto')); if (!go.length) return no(m('events.confirmAuto'))
        const done = await Promise.all(go.map(async (x) => ({ x, d: await x.ev.choose(to, b, agreed) }))), ok = done.filter((y) => y.d.ok)
        if (ok.length) save(to === 'off' ? { mode: 'off', auto: [] } : { mode: to, bot: b, auto: to === 'auto' ? [...new Set([...(agreed ? [] : was.auto), ...ok.map((y) => y.x.e.key)])] : [] }); if (go.length < l.length) log.say(`没有确认全自动的公司照旧只提醒：${l.filter((x) => !go.includes(x)).map(label).join('、')}`); return sum(done)
      }); o.changed(); o.moved(); return r ?? no(m('events.failed'))
    },
    /** 点了一种事件的开关：登录着的几家一起。 */
    set(k: Kind, yes: boolean): Done {
      const c = cfg(), l = on(); if (!good().length) return no(m('events.signInFirst')); if (c.mode === 'off') return no(m('events.chooseMode')); save({ shut: yes ? c.shut.filter((x) => x !== k) : [...new Set([...c.shut, k])] })
      return l.length ? sum(l.map((x) => ({ x, d: x.ev.set(k, yes) }))) : no(m('companies.allOff'))
    },
    /** 点了一家的开关。 */
    async watch(key: string, yes: boolean): Promise<Done> {
      const x = live.get(key); if (!x?.here) return no(m('companies.notSignedIn')); const c = cfg(); log.say(`${label(x)}的提醒：点了${yes ? '打开' : '关闭'}`); save({ off: yes ? c.off.filter((y) => y !== key) : [...new Set([...c.off, key])] })
      await turn(forLog('开关一家'), async () => { if (!yes) await x.ev.leave(forLog('主人关掉了这一家的开关')); await settle(forLog('主人打开了这一家的开关')) }); o.moved(); return { ok: true, message: m(yes ? 'companies.watchOn' : 'companies.watchOff', { org: x.e.label }) }
    },
    /** 一家没开成，再试一次。 */
    retry(key: string): Done { const x = live.get(key); if (!x?.here || x.e.state !== 'ok') return no(m('companies.notSignedIn')); log.say(`${label(x)}：点了重试`); if (x.ev.bad()) { void turn(forLog('重试'), () => settle(forLog('点了重试'))); return { ok: true, message: '' } } return x.ev.retry() },
    /** 要退出这一家了：先停下它，别家不动。 */
    async hold(key: string): Promise<() => void> { const x = live.get(key); if (!x) return () => {}; const why = forLog('主人点了退出这一家'); leaving.set(key, why); const back = await x.ev.hold(why); return () => { void turn(forLog('退出以后'), async () => { back() }) } },
    botsChanged(): void { for (const x of live.values()) x.ev.botsChanged() }, robotSays(t: string): void { for (const x of live.values()) x.ev.robotSays(t) },
    /** 全部删除时用：开关都关掉；erase 才把收到的也删掉。 */
    async wipe(erase: boolean): Promise<void> {
      let bad: unknown; await turn(forLog('清空个人事件'), async () => { await Promise.all([...live.values()].map((x) => x.ev.clear())); asleep.close(); set = { ...EMPTY }; try { rmSync(o.file(), { force: true }); if (erase) rmSync(inboxRoot(), { recursive: true, force: true }); else await switchOff(log) } catch (e) { bad = e } }); o.changed(); o.moved(); if (bad) throw bad
    },
    async stop(): Promise<void> { dead = true; asleep.close(); await Promise.all([...live.values()].map((x) => x.ev.stop())) }
  }
}
