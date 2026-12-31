// 检查结果怎么说。整台电脑的问题单独列，每个连接各说各的。纯判断，不联网、不读文件。
import type { Binding } from './config'
import type { Verdict } from './dingtalk/credentials'
import type { Live } from './dingtalk/stream'
import type { Act } from './issues'
import type { Bots } from './orca/bots'
import type { Halt, Mode } from './events'
import { cat, isMsg, m, semi, type Text } from './text'
export type Tone = 'success' | 'warning' | 'danger'
/** 整台电脑的问题，正常时没有。blocks：不解决就不能连接。 */
export type Problem = { id: 'home' | 'keyring' | 'bots'; title: Text; detail: Text; how: Text; tone: Tone; blocks: boolean }
/** word 是几个字的状态；detail 一句话说原因；how 说怎么办；act 是点一下能做什么。 */
export type Health = { tone: Tone; word: Text; detail: Text; how: Text; act: Act }
export type Facts = { homeProblem: Text; configProblems: Text[]; configBroken: boolean; configFile: string; keyring: boolean | string; bots: Bots }

export function machineProblems(f: Facts): Problem[] {
  const out: Problem[] = [], add = (id: Problem['id'], title: Text, detail: Text, how: Text, blocks: boolean) => { out.push({ id, title, detail, how, tone: blocks ? 'danger' : 'warning', blocks }) }, RETRY = m('checks.how.retry')
  if (f.homeProblem) add('home', m('checks.home.title'), f.homeProblem, m('checks.home.how'), true)
  else if (f.configProblems.length) add('home', m('checks.config.title'), semi(f.configProblems), m('checks.config.how', { file: f.configFile }), f.configBroken)
  if (f.keyring === false) add('keyring', m('checks.keyring.title'), m('checks.keyring.detail'), m('checks.keyring.how'), true)
  else if (f.keyring !== true) add('keyring', m('checks.keyring.unknown'), f.keyring, RETRY, false)
  if (!f.bots.ok) add('bots', m('checks.bots.title'), f.bots.why, RETRY, true)
  return out
}
/** 刚连，还没有结果。只是一小会儿，不算问题。 */
export const isConnecting = (h: Pick<Health, 'word'>): boolean => isMsg(h.word) && h.word.k === 'checks.word.connecting'
export function health(b: Binding, hasSecret: boolean, verdict: Verdict | null, bot: { paused: boolean } | null | undefined, live: Live | null = null): Health {
  const h = (tone: Tone, word: Text, detail: Text, how: Text = '', act: Act = ''): Health => ({ tone, word, detail, how, act }), AGAIN = m('checks.word.reconnect')
  if (bot === null) return h('danger', m('checks.word.botGone'), m('checks.botGone.detail'), m('checks.botGone.how'))
  if (!b.robot || !hasSecret) return h('danger', AGAIN, m('checks.noSecret'), '', 'reconnect')
  if (verdict?.kind === 'rejected') return h('danger', AGAIN, m('checks.rejected'), '', 'reconnect')
  if (verdict?.kind !== 'ok' && !live) return h('warning', m('checks.word.unchecked'), verdict?.why ?? m('checks.unchecked'), '', 'retry')
  if (bot?.paused) return h('warning', m('checks.word.botPaused'), m('checks.botPaused.detail'), m('checks.botPaused.how'))
  if (!b.owner) return h('warning', m('checks.word.owner'), m('checks.owner.detail'), '', 'settings')
  if (live?.state === 'connecting') return h('warning', m('checks.word.connecting'), m('checks.connecting'))
  if (live?.state === 'down') return h('warning', m('checks.word.reconnecting'), m('checks.down', { why: live.why }), '', 'retry')
  if (live?.state === 'off') return h('danger', m('checks.word.off'), live.why || m('checks.off'), '', 'retry')
  return h('success', m('checks.word.connected'), m('checks.connected'))
}
/** 状态栏上的一句话，和停在上面看到的。颜色只选语气：danger 已经停了要人处理，warning 要留意，其余 neutral。 */
export type Overall = { text: Text; tone: 'neutral' | 'warning' | 'danger'; tip: Text }
/** 个人事件现在怎样。in：登录着钉钉；dead：该收的一种都没收着。 */
export type Personal = { /** 登录着几家时：提醒停了几家，登录过期几家。只有一家时都是 0，照原来的说。 */ stopped?: number; expired?: number; in: boolean; mode: Mode; halt: Halt | null; bot: string; failed: number; dead: boolean }
/** 想开的里面有没开成的，而且一种都没在收。 */
export const allFailed = (l: { status: string }[]): boolean => l.some((e) => e.status === 'failed') && !l.some((e) => e.status === 'on' || e.status === 'opening')
const clip = (s: string): string => { const c = [...s]; return c.length > 5 ? c.slice(0, 5).join('') + '…' : s }
/** 同时有几种情况，只报最要紧的一种；别的放在提示里。 */
export function overall(problems: Problem[], all: (Health & { bot: string })[], p: Personal): Overall {
  const bad = problems.filter((x) => x.tone === 'danger').length + all.filter((h) => h.tone === 'danger').length, rest = problems.filter((x) => x.tone !== 'danger').length + all.filter((h) => h.tone === 'warning').length
  const n = all.length, why: Text[] = [...problems.map((x) => x.title), ...all.filter((h) => h.tone !== 'success').map((h) => m('checks.bar.bot', { bot: h.bot, word: h.word }))], auto = p.mode === 'auto'
  const s = (tone: Overall['tone'], text: Text, tip: Text): Overall => ({ tone, text: m('checks.bar', { text }), tip: semi([m('checks.bar', { text: tip }), ...why]) }), h = p.halt, PAUSED = m('checks.bar.autoPaused'), OPEN = m('checks.bar.open')
  if (h?.why === 'auth') return s('danger', PAUSED, m('checks.tip.auth'))
  if (h?.why === 'denied') return s('danger', PAUSED, m('checks.tip.denied'))
  if (h?.why === 'self') return s('danger', PAUSED, m('checks.tip.self'))
  if (h && h.why !== 'choose') return h.mode === 'auto' ? s('danger', PAUSED, m(h.why === 'gone' ? 'checks.tip.autoGone' : 'checks.tip.autoBotPaused', { name: h.name })) : s('danger', m('checks.bar.eventsPaused'), m(h.why === 'gone' ? 'checks.tip.eventsGone' : 'checks.tip.eventsBotPaused', { name: h.name }))
  if (auto && p.dead) return s('danger', PAUSED, m('checks.tip.dead', { n: p.failed }))
  if (bad) return s('danger', m('checks.bar.bad', { n: bad }), OPEN)
  if (p.expired) return s('danger', m('checks.bar.expired', { n: p.expired }), m('checks.tip.expired', { n: p.expired }))
  if (p.stopped) return s('warning', m('checks.bar.stopped', { n: p.stopped }), m('checks.tip.stopped', { n: p.stopped }))
  if (p.failed) return s('danger', m(auto ? 'checks.bar.autoFailed' : 'checks.bar.copilotFailed', { n: p.failed }), m(auto ? 'checks.tip.autoFailed' : 'checks.tip.copilotFailed', { n: p.failed }))
  if (h) return s('warning', m('checks.bar.choose'), m('checks.tip.choose'))
  if (auto) return s('warning', m('checks.bar.auto', { bot: clip(p.bot) }), m('checks.tip.auto', { bot: p.bot }))
  if (rest) return s('warning', m('checks.bar.rest', { n: rest }), OPEN)
  const linked = n ? m('checks.tip.linked', { n }) : ''
  if (p.mode === 'copilot') return s('neutral', n ? m('checks.bar.copilotLinked', { n }) : m('mode.copilot'), cat(m('checks.tip.copilot', { bot: p.bot }), linked))
  if (n) return s('neutral', m('checks.bar.linked', { n }), cat(m(p.in ? 'checks.bar.in' : 'checks.bar.out'), linked))
  return p.in ? s('neutral', m('checks.bar.in'), m('checks.tip.in')) : s('neutral', m('checks.bar.out'), m('checks.tip.out'))
}
