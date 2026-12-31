// 把主人在钉钉里收到的，攒一攒交给一个 bot。没交到的一直留着再交：重复一次只是多看一眼，漏掉就误事了。
// 副驾驶：都进同一个聊天，bot 只提醒主人，它回的话哪里都不发。
// 全自动：一个会话一个聊天，免得把甲说的写给乙；bot 要回的话由 auto.ts 用主人的名义发，这里只管交和认。
import { createHash } from 'node:crypto'
import { createReplies, newReplyTag, readReply, risk, riskName, STALE, type SendResult, type To } from './auto'
import { LIMIT_MINUTES, type Options } from './fields'
import { chatter } from './filter/filter'
import type { Trouble } from './issues'
import { explain, span, type Log } from './log'
import type { Bot } from './orca/bots'
import { chatGone, createDesk, isPaused } from './orca/desk'
import { newsBody, newsSubject, placeOf, type From, type Group, type How } from './orca/news'
import { type Inbox, type Sender } from './store/inbox'
import type { Wait } from './store/pending'
import { patience, type Chat } from './same'
import { forLog, inZh, list as several, m, say, t, type Text } from './text'
const MINUTE = 60000, HOUR = 60 * MINUTE
/** 一直在说也最多等这么久；bot 还在忙上一封时，最多等它这么久。 */
const LONGEST = MINUTE, BUSY = 5 * MINUTE
/** 交了这么久没有回音就告诉主人；bot 不见了这么久才当它删了：刚开机时列表可能不全。 */
const MUTE = 15 * MINUTE, GONE = 2 * MINUTE
/** Orca 刚打开时，标签页可能还没恢复好：这么久以内不急着说它不在了。 */
const SETTLE = 30000, BACKOFF = [1, 5, 30]
/** 刚开始的这么久以内，不急着说「邮箱助手」的那条对不上：别家可能还没打开。 */
const EARLY = 10000
/** 断开期间来的，这么久以内的还照样回；再早的只提醒主人。 */
const FRESH = 2 * HOUR
/** 晚几分钟就没用了的：私聊、@ 我的、审批、会议，和要马上告诉主人的话。 */
const urgent = (w: Wait): boolean => ['dm', 'at', 'stamp', 'video', 'alert'].includes(w.kind)
/** 哪些到时候交了，下一次什么时候再看。私聊和 @ 的按会话、审批和会议按种类，停一停就交；别的从第一件起攒够时间一起交。断开期间补来的合成一批。 */
export function due(all: Wait[], now: number, quietMs: number, slowMs: number): { go: Wait[]; next: number } {
  const boxes = new Map<string, Wait[]>(); for (const w of all) { const k = !urgent(w) ? 'slow' : w.late ? 'late' : w.kind === 'stamp' || w.kind === 'video' ? w.kind : `c:${w.conv}`; boxes.set(k, [...(boxes.get(k) ?? []), w]) }
  const go: Wait[] = []; let next = Infinity
  for (const [k, ws] of boxes) { const first = ws[0]!.came, last = ws.at(-1)!.came, at = k === 'slow' ? first + slowMs : ws.some((w) => w.kind === 'alert') ? first : Math.min(last + quietMs, first + Math.max(LONGEST, quietMs)); if (at <= now) go.push(...ws); else next = Math.min(next, at) }
  return { go, next }
}
const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/** 交出去、还在等 bot 看完的那一封。since：从什么时候起一直没有回音。 */
type Flight = { requestId: string; at: number; since: number; /** 全自动里是哪个会话的，空的就是大家共用的那个聊天。 */ conv: string; /** 认回复用的记号；空的就是这一封不能回。 */ tag: string; to: To | null; /** 里面最后一条是什么时候说的：在这以后主人自己说过话，就不替主人回了。 */ last?: number }
export type Working = 'copilot' | 'auto'
export type Pilot = ReturnType<typeof createPilot>
export function createPilot(o: {
  log: Log; options: () => Options
  /** null 是已经没有这个 bot，undefined 是没查到列表。 */
  bot: (id: string) => Bot | null | undefined
  /** 本机连着的机器人叫什么。 */
  robots: () => string[]
  /** 用主人的名义发一条。 */
  send: (to: To, text: string, key: string) => Promise<SendResult>
  /** 钉钉不让发的原因，空的就是能发。不能发的时候只提醒，和副驾驶一样。会说给主人听，所以可以是「哪一句加参数」。 */
  blocked: () => Text
  changed: () => void; onPaused: () => void
  /** 这个 bot 被删了：不能再监听。 */
  gone: () => void
  /** 登录着几家时，这是哪一家，和 bot 用 dws 时要写的「公司:人」；只有一家就是空的。 */
  org: () => string; profile: () => string
  /** bot 找得到 orca-dingtalk 技能没有。 */
  skilled: () => boolean
  /** 信里叫 bot 用 dws 时，dws 怎么写：用的是插件自己下载的那份时，要写完整的位置。不给就写 dws。 */
  dws?: () => string
  /** 「邮箱助手」的这条私聊，几家收到的邮件里有没有同一封。有就算抵掉了，says 是和哪一封；没有就写为什么。 */
  letter: (c: Chat) => { hit: boolean; says: string }
}) {
  const log: Log = { ...o.log, say: (s) => o.log.say(`${mode === 'auto' ? '全自动' : '副驾驶'}：${s}`) }, began = Date.now()
  let mode: Working = 'copilot', box: Inbox | null = null, id = '', name = '', timer: NodeJS.Timeout | undefined, poll: NodeJS.Timeout | undefined, flights: Flight[] = [], fails = 0, retry = 0, missing = 0, why: Text = '', working: Promise<void> = Promise.resolve(), busy = false, held = false, muted = false, waitedBot = '', woke = 0
  let gave: number[] = [], said: { text: string; at: number }[] = []; const took = new Set<string>()
  const desk = createDesk({ log, cli: () => o.options().orcaCli, bot: () => ({ id, name: o.bot(id)?.name ?? name }) })
  /** 全自动里要让主人知道的一句：排进共用的那个聊天，由 bot 原样转告。存下的是写好的字，照这一刻的语言。 */
  const tell = (key: string, note: Text): void => { box?.pending.alert(key, say(note)); wake() }
  const replies = createReplies({ log, options: o.options, send: o.send, allowed: () => !!box && !held && !muted && mode === 'auto' && !o.blocked() && !o.bot(id)?.paused, tell, changed: () => o.changed() })
  const keepFlights = (b: Inbox): void => b.set('flights', flights.length ? JSON.stringify(flights) : ''), wait = (): number => Math.min(...flights.map((f) => f.since))
  /** 每个会话在 Orca 里是哪个聊天。 */
  const chats = (b: Inbox): Record<string, string> => { try { return JSON.parse(b.get('chats') || '{}') as Record<string, string> } catch (e) { log.say(`记着的聊天读不出来，从头记：${explain(e)}`); return {} } }
  const chatOf = (b: Inbox, conv: string): string => (conv ? chats(b)[conv] ?? '' : b.get('chat')), setChat = (b: Inbox, conv: string, chat: string): void => { if (!conv) return b.set('chat', chat); const { [conv]: _was, ...rest } = chats(b); b.set('chats', JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-299), [conv, chat]]))) }
  const list = (k: string): string[] => { try { const x: unknown = JSON.parse(box?.get(k) || '[]'); return Array.isArray(x) ? x as string[] : [] } catch (e) { log.say(`记着的「${k}」读不出来，从头记：${explain(e)}`); return [] } }
  // ---------- 哪些不交 ----------
  /** 自己发的、本机机器人回给主人的，不交：不然会自己和自己说起来。返回原因，空的就是要交。 */
  function judge(m: Sender): string {
    const me = box!.self(), no = (s: string): string => { log.say(`不交给 bot：${s}`); return s }
    if (me && m.senderId ? m.senderId === me : !!m.sender && m.sender === box!.get('name') && !o.robots().includes(m.sender)) return no(forLog(me ? '主人自己发的' : '主人自己发的，编号还没认准，按名字拦的'))
    if (m.single && list('robots').includes(m.conv)) return no(forLog('本机机器人的单聊'))
    const t = plain(m.text), now = Date.now(), byName = !!m.sender && o.robots().includes(m.sender); said = said.filter((x) => now - x.at < 10 * MINUTE)
    if (!byName && !(t.length >= 12 && said.some((x) => x.text.startsWith(t) || t.startsWith(x.text)))) return '' // 太短的话人也会说，不拿来认
    if (m.single) { box!.set('robots', JSON.stringify([...list('robots'), m.conv].slice(-200))); return no(forLog(`本机机器人回的（按${byName ? '名字' : '内容'}认出来的），这个单聊以后都不交`)) }
    return no(forLog('本机机器人在群里回的'))
  }
  // ---------- 交 ----------
  const arm = (ms: number): void => { clearTimeout(timer); if (box && !held && Number.isFinite(ms)) { timer = setTimeout(() => wake(), Math.min(Math.max(20, ms), HOUR)); timer.unref?.() } }
  /** 看一眼有没有该交的。一次只做一件。 */
  function wake(): void { if (busy || !box || held) return; busy = true; working = step().catch((e: unknown) => { log.say(`出错了，1 分钟后再来：${explain(e)}`); arm(MINUTE) }).finally(() => { busy = false }) }
  /** 「邮箱助手」的私聊先等一等，看有没有同一封邮件：有就不交，等满了还没有就照常交。别的都不动。passed 是等满了的。 */
  const passed = new Set<string>()
  function sift(b: Inbox, ws: Wait[], now: number): { all: Wait[]; until: number } {
    let until = Infinity; const all = ws.filter((w) => {
      if (w.kind !== 'dm' || passed.has(w.id)) return true; const c = b.helper(w.object); if (!c) return true
      const { hit, says } = o.letter({ ...c, came: w.came }); if (hit) { b.pending.skip(w.id); log.say(`邮箱助手的一条私聊和${says}，只存下，不提醒`); return false }
      const end = Math.max(w.came + patience(), woke + Math.min(EARLY, patience())); if (now < end) { until = Math.min(until, end); return false }
      passed.add(w.id); log.say(`邮箱助手的一条私聊等了 ${span(now - w.came)}，没有对上邮件，照常提醒：${says}`); return true
    }); return { all, until }
  }
  /** 没交成的原因，最近问题里看得到。同一个原因不重复报。 */
  const wrong = (s: Text): void => { if (inZh(why) !== inZh(s)) { why = s; o.changed() } }
  async function step(): Promise<void> {
    const b = box!, x = o.options(), now = Date.now(), { all, until } = sift(b, b.pending.all(), now); if (!all.length) return arm(until - now)
    const d = due(all, now, x.urgentSeconds * 1000, x.slowMinutes * MINUTE), go = d.go, next = Math.min(d.next, until); if (!go.length) return arm(next - now)
    const bot = o.bot(id), stay = (s: string, ms: number): void => { if (waitedBot !== s) { waitedBot = s; log.say(`${s}，先攒着，现在有 ${all.length} 件`) } arm(ms) }
    if (bot === null) { missing ||= now; if (now - missing > GONE) { log.say('选的 bot 已经不在了，停止监听'); o.gone(); return } return stay(forLog('选的 bot 不在列表里'), MINUTE / 2) } missing = 0
    if (bot?.paused) return stay(forLog('bot 暂停着'), MINUTE / 2)
    if (retry > now) return arm(retry - now)
    const [part, free] = ready(b, go, now); if (!part) return arm(Math.min(free, next) - now) // 看完了会来叫
    gave = gave.filter((t) => now - t < LIMIT_MINUTES * MINUTE); if (gave.length >= x.askLimit) return stay(forLog(`${LIMIT_MINUTES} 分钟里已经交了 ${gave.length} 次`), gave[0]! + LIMIT_MINUTES * MINUTE - now)
    waitedBot = ''; await hand(b, part.ws, part.conv)
    if (box === b) arm(200)
  }
  /** 到时候了的里面，先交哪一封。副驾驶全部一封；全自动一个会话一封，别的一封。同一个聊天里上一封还没看完，就先等着。free 是最早什么时候不用再等。 */
  function ready(b: Inbox, go: Wait[], now: number): [{ conv: string; ws: Wait[] } | undefined, number] {
    const m = new Map<string, Wait[]>(); for (const w of go) { const k = mode === 'auto' && !o.blocked() && w.conv && (w.kind === 'dm' || w.kind === 'at') && (!w.late || now - b.pending.line(w).at < FRESH) ? w.conv : ''; m.set(k, [...(m.get(k) ?? []), w]) }
    let free = Infinity; for (const [conv, ws] of m) { const at = Math.max(0, ...flights.filter((f) => f.conv === conv).map((f) => f.at + BUSY)); if (at <= now) return [{ conv, ws }, 0]; free = Math.min(free, at) } return [undefined, free]
  }
  /** 合成几处：同一个会话的、同一类的在一起。只有客套话的会话不交。 */
  function groups(b: Inbox, ws: Wait[]): { gs: Group[]; idle: number } {
    const m = new Map<string, Wait[]>(); for (const w of ws) { const k = w.conv ? `c:${w.conv}` : w.kind; m.set(k, [...(m.get(k) ?? []), w]) } let idle = 0
    const gs = [...m.values()].flatMap((all): Group[] => {
      const lines = all.map((w) => b.pending.line(w)).sort((p, q) => p.at - q.at), at = all.some((w) => w.kind === 'at'), p = all[0]!.conv ? b.pending.place(all[0]!.conv) : null
      if (p && lines.every((l) => !l.files.length && chatter(l.text))) { idle += lines.length; return [] }
      return [{ kind: at ? 'at' : all[0]!.kind, title: p?.title ?? '', lines, late: all.every((w) => w.late) }]
    }); const rank = (g: Group): number => ['alert', 'dm', 'at'].indexOf(g.kind) + 1 || 9; return { gs: gs.sort((p, q) => rank(p) - rank(q)), idle }
  }
  async function hand(b: Inbox, ws: Wait[], conv: string): Promise<void> {
    const ids = ws.map((w) => w.id), { gs, idle } = groups(b, ws); b.pending.take(ids); if (idle) log.say(`${idle} 条只是客套话，不交`)
    if (!gs.length) { b.pending.done(ids); return }
    const t0 = Date.now(), n = ws.length - idle, back = (text: string, ms: number): void => { b.pending.back(); retry = Date.now() + ms; log.say(`没交成，${span(ms)}后再交：${text}`) }
    let at = b.get('desk'); if (at) { const on = await desk.alive(at); if (box !== b) return; if (on === false) { if (Date.now() - began < SETTLE) return back(forLog('收发台还没恢复好'), 3000); log.say('收发台不在了，重新开一个'); at = ''; flights = []; keepFlights(b) } }
    // text 是 Orca 那边的原话，或者「哪一句加参数」；日志里写中文，最近问题里照界面的语言。原话要遮掉编号、截短
    const brief = (x: Text, n: number): Text => (typeof x === 'string' ? log.mask(x).slice(0, n) : x)
    const bad = (text: Text): void => { const wait = BACKOFF[Math.min(BACKOFF.length - 1, fails++)]!; back(inZh(text), wait * MINUTE); wrong(m('pilot.hand.failed', { why: brief(text, 150) })) }
    if (!at) { const r = await desk.open(); if (box !== b) { if (r.ok) void desk.close(r.value); return } if (!r.ok) return bad(m('pilot.hand.noTab', { why: brief(r.why, 130) })); at = r.value; b.set('desk', at) }
    const { how, tag, to } = mode === 'auto' && !o.blocked() ? may(b, conv, gs[0]!) : { how: { mode: 'copilot', held: mode === 'auto' } as How, tag: '', to: null }, from: From = { org: o.org(), profile: o.profile(), skill: o.skilled(), dws: o.dws?.() || 'dws' }, subject = newsSubject(gs, from.org), body = newsBody(gs, how, from); let chat = chatOf(b, conv), r = await desk.send(at, chat, subject, body)
    if (!r.ok && chat && chatGone(r)) { log.say('原来的 Orca 聊天已经关了，换一个新聊天再交'); chat = ''; r = await desk.send(at, '', subject, body) }
    if (box !== b) { if (r.ok) log.say('交到的时候已经停下了，它回的话不发'); return }
    if (!r.ok && isPaused(r)) { back(forLog('bot 暂停着'), MINUTE); o.onPaused(); return }
    if (!r.ok) return bad(r.why)
    b.pending.done(ids); fails = retry = 0; why = ''; gave.push(Date.now()); if (r.value.chat) setChat(b, conv, r.value.chat)
    const f: Flight = { requestId: r.value.requestId, at: Date.now(), since: Date.now(), conv, tag, to, last: Math.max(...gs.flatMap((g) => g.lines.map((l) => l.at))) }, was = flights.find((x) => x.conv === conv && !x.tag); if (!tag && was) f.since = was.since
    flights = [...flights.filter((x) => x !== was), f]; keepFlights(b); log.say(`交给 bot 了：${n} 件，${gs.length} 处，${mode === 'auto' ? (o.blocked() ? '只提醒，' : tag ? '可以回，' : conv ? `不能回（${inZh(how.stop)}），` : '') : ''}信号 ${f.requestId}，最早的等了 ${span(t0 - ws[0]!.came)}，${chat ? '接着原来的聊天' : '新开一个聊天'}，${Date.now() - t0}ms`); o.changed(); listen()
  }
  /** 全自动里这一封能不能回。钱、合同、人事、承诺时间，回满了的，都只来问主人。 */
  function may(b: Inbox, conv: string, g: Group): { how: How; tag: string; to: To | null } {
    const no = (stop: Text): { how: How; tag: string; to: null } => ({ how: { mode: 'auto', ...(conv && { stop }) }, tag: '', to: null }); if (!conv) return no('')
    const { single } = b.pending.place(conv), who = placeOf(g), to: To = { conv, single, id: single ? b.pending.peer(conv, b.self()) : conv, who }, r = risk(g.lines.map((l) => l.text).join('\n'))
    if (r) return no(m('pilot.stop.risk', { what: riskName(r) })); if (!to.id) return no(m('pilot.stop.noId')); if (replies.full(conv, who)) { o.changed(); return no(m('pilot.stop.full', { n: o.options().autoLimit })) }
    const tag = newReplyTag(); return { how: { mode: 'auto', tag }, tag, to }
  }
  // ---------- 看它看完没有 ----------
  function listen(): void {
    clearTimeout(poll); if (!box || !flights.length || held) return; const age = Date.now() - Math.max(...flights.map((f) => f.at)), b = box
    poll = setTimeout(() => { void (async () => {
      const at = b.get('desk'), r = at ? await desk.answers(at) : null; if (box !== b) return
      for (const f of [...flights]) {
        const a = r?.ok ? r.value.find((x) => x.requestId === f.requestId && !took.has(x.id)) : undefined, over = !a && !!f.tag && Date.now() - f.at > STALE; if (!a && !over) continue
        flights = flights.filter((x) => x !== f); keepFlights(b)
        if (a) { took.add(a.id); if (a.chat) setChat(b, f.conv, a.chat); log.say(`bot 看完了，用了 ${span(Date.now() - f.at)}`); if (f.tag && f.to) answered(b, f, f.to, a.body) } // 副驾驶里它回的话只用来知道看完了，不发到任何地方
        else { log.say(`交给 bot 的信 ${f.requestId}，${span(STALE)}没有回音，不等了`); tell(`mute.${f.requestId}`, m('pilot.mute.told', { who: f.to?.who ?? '', n: STALE / MINUTE })) }
        o.changed(); wake()
      }
      if (flights.length && Date.now() - wait() > MUTE) o.changed()
    })().catch((e: unknown) => log.say(`看 bot 看完没有时出错：${explain(e)}`)).finally(listen) }, age < 3 * MINUTE ? 2000 : age < 30 * MINUTE ? 5000 : MINUTE / 2); poll.unref?.()
  }
  /** 全自动里 bot 看完了：要回的排去发，不该发的拦下来告诉主人。 */
  function answered(b: Inbox, f: Flight, to: To, body: string): void {
    if (muted) { log.say('bot 写了回复，但正在停下全自动，不发'); return }
    const { text, why } = readReply(body, f.tag), r = risk(text, true), stop: Text = why || (text && o.blocked()) || (r && m('pilot.stop.replyRisk', { what: riskName(r) })) || (text && b.pending.mine(f.conv, b.self(), f.last ?? f.at) > replies.count(f.conv, f.last ?? f.at) ? m('pilot.stop.owner') : '') || (text && replies.full(f.conv, to.who) ? m('pilot.stop.full', { n: o.options().autoLimit }) : '')
    if (!text && !why) { log.say('bot 说不用回'); return }
    if (stop) { log.say(`bot 写的回复没有发：${inZh(stop)}`); tell(`stop.${f.requestId}`, m('pilot.unsent', { who: to.who, why: stop })); return }
    replies.push(to, text, `orca-${createHash('sha256').update(f.requestId).digest('hex').slice(0, 24)}`)
  }
  const tick = setInterval(() => wake(), MINUTE / 2); tick.unref?.()
  return {
    /** 开始给这个 bot 交。上次没交完的接着交。 */
    start(b: Inbox, bot: { id: string; name: string }, me: string, how: Working): void {
      mode = how; muted = false; box = b; ({ id, name } = bot); held = false; woke = Date.now(); passed.clear(); fails = retry = missing = 0; why = waitedBot = ''; b.set('name', me); b.pending.back(); b.judge(judge)
      try { flights = JSON.parse(b.get('flights') || '[]') as Flight[] } catch (e) { flights = []; log.say(`上次交到哪读不出来：${explain(e)}`) }
      const n = b.pending.all().length; log.say(`开始，交给「${name}」${n ? `，上次还有 ${n} 件没交` : ''}${flights.length ? `，有 ${flights.length} 封还在等它看完` : ''}`); if (mode === 'auto') replies.start(b); listen(); wake()
    },
    /** 停下。sleep：插件要停了或者换账号，回来接着做。swap：换模式或者换 bot，没交的留给下一个，没回完的告诉主人；same 是 bot 没换，标签页留着用。off：不再监听了，都不要了。 */
    async stop(how: 'sleep' | 'swap' | 'off', same = false): Promise<void> {
      const b = box; box = null; for (const t of [timer, poll]) clearTimeout(t); const open = flights.filter((f) => f.tag).map((f) => f.to!.who); flights = []; const unsent = replies.stop(how !== 'sleep'); if (!b) return; b.judge(null); await Promise.race([working, new Promise((r) => setTimeout(r, how === 'sleep' ? 1500 : 8000))])
      if (how === 'sleep') return; const at = b.get('desk'), n = b.pending.all().length, left = [...new Map([...unsent, ...open].map((w) => [inZh(w), w])).values()]; for (const k of ['chat', 'chats', 'flights', ...(same ? [] : ['desk']), ...(how === 'off' ? ['sent'] : [])]) b.set(k, '')
      if (how === 'off') b.pending.clear(); else { b.pending.back(); if (left.length) b.pending.alert(`left.${Date.now()}`, t('pilot.left', { who: several(left) })) }
      log.say(`停了${n ? `，还没交的 ${n} 件${how === 'off' ? '不交了' : '接着交'}` : ''}${left.length ? `，还没回完的 ${left.length} 处` : ''}`); if (at && !same) await desk.close(at)
    },
    /** 退出登录时先别交；接着收时再来。 */
    hold(x: boolean): void { held = x; if (x) for (const t of [timer, poll]) clearTimeout(t); else { listen(); wake(); if (box && mode === 'auto') replies.start(box) } },
    /** 点了「切回」：从这一刻起不再替主人发。 */
    quiet(x: boolean): void { muted = x },
    /** 来了新的，或者 bot 有变化。 */
    kick(): void { wake() },
    /** 本机的机器人要往钉钉说这句话了：等下送回来时好认出来。 */
    robotSays(text: string): void { if (!box) return; const t = plain(text); if (t.length >= 12) said = [...said, { text: t.slice(0, 200), at: Date.now() }].slice(-100) },
    troubles(): Trouble[] {
      if (!box) return []; const x = (key: string, badge: Text, msg: Text): Trouble => ({ key: `pilot.${key}`, source: m(mode === 'auto' ? 'mode.auto' : 'mode.copilot'), level: 'warning', badge, msg, act: '', botId: '', id: '' })
      return [...(why ? [x('hand', m('pilot.hand.badge'), why)] : []), ...replies.troubles(), ...(flights.length && Date.now() - wait() > MUTE ? [x('mute', m('pilot.mute.badge'), m(mode === 'auto' ? 'pilot.mute.auto' : 'pilot.mute.copilot', { bot: name, n: Math.round(MUTE / MINUTE) }))] : [])]
    },
    end(): void { clearInterval(tick) }
  }
}
