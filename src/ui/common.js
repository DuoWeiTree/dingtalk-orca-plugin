// 面板和本机网页共用的：拼网页、图标、时间的说法、复制、悬停提示。上半部分不碰页面，自动测试直接用。
// 给人看的字都从 i18n 取（t 加上那一句的名字和参数），这里不写死哪一种语言。
import { ago, clock, lang, langOf, lasted, localize, setLang, t, when } from './i18n/text.js'
export { ago, clock, lang, langOf, lasted, localize, setLang, t, when }
/** @typedef {import('./i18n/text.js').Key} Key */
/** 界面看到的样子：后台给的每一处「哪一句加参数」都已经照现在的语言写成了字（localize 以后）。
 * @typedef {import('../protocol').Shown<import('../protocol').State>} State
 * @typedef {import('../protocol').Shown<import('../protocol').BotRow>} BotRow
 * @typedef {import('../protocol').Shown<import('../protocol').Company>} Company
 * @typedef {import('../protocol').Shown<import('../protocol').Connection>} Connection
 * @typedef {import('../protocol').Shown<import('../protocol').Scan>} Scan
 * @typedef {import('../protocol').Shown<import('../protocol').Reach>} Reach
 * @typedef {import('../protocol').Shown<import('../protocol').FieldView>} FieldView
 * @typedef {import('../protocol').Shown<import('../protocol').Done>} Done
 * @typedef {import('../protocol').Shown<import('../protocol').Opened>} Opened */
/** 已经是网页代码的一段，不用再转。 */
class Raw {
  /** @param {string} s */
  constructor(s) { this.s = s }
  toString() { return this.s }
}
export const raw = (/** @type {string} */ s) => new Raw(s)
const MARKS = /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })
/** @param {unknown} v @returns {string} */
const put = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(put).join('') : v === null || v === undefined || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => MARKS[c] ?? c)
/** 拼网页。填进去的字一律转义：机器人名、来访者的名字都是别人起的，不能让它变成网页代码。
 * @param {TemplateStringsArray} s @param {unknown[]} v */
export const html = (s, ...v) => raw(s.reduce((out, x, i) => out + x + (i < v.length ? put(v[i]) : ''), ''))
export const ICONS = {
  brand: raw('<svg width="26" height="26" viewBox="0 0 28 28" fill="none"><path d="M22.8 6.4L5.8 12.6c-.8.3-.8 1.4 0 1.7l5 1.8 1.9 5.3c.3.7 1.3.8 1.7.2l2.7-4 4.7 1.6c.7.2 1.5-.3 1.6-1l1.5-10.6c.1-.8-.7-1.5-2.1-1.2z" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  check: raw('<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  checkLg: raw('<svg width="24" height="24" viewBox="0 0 28 28" fill="none"><path d="M6.5 14.5L11.5 19.5L21.5 9" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  back: raw('<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  more: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="3.5" cy="8" r="1.2" fill="currentColor"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/><circle cx="12.5" cy="8" r="1.2" fill="currentColor"/></svg>'),
  copy: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9V9.1A1.4 1.4 0 0 0 3.9 10.5H5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  share: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M10.5 3.5L13.5 6.5L10.5 9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 6.5H7a4 4 0 0 0-4 4V12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  arrowRight: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M3.5 8H12.5M9.5 5L12.5 8L9.5 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  external: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M6.5 3.5H12.5V9.5M12.5 3.5L5 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  refresh: raw('<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M13 8A5 5 0 1 1 11.4 4.3M13 3.2V5.8H10.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  wifiOff: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M3 3l18 18M8.5 12.6a5.5 5.5 0 0 1 6.7-.3M5.3 9.4a9.8 9.8 0 0 1 13.4 0M12 18.5h.01" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  lock: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="5" y="11" width="14" height="9" rx="2.5" stroke="currentColor" stroke-width="1.75"/><path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  phone: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="6.5" y="3" width="11" height="18" rx="2.5" stroke="currentColor" stroke-width="1.75"/><path d="M10.5 17.5h3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  clock: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.75"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  alert: raw('<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.5"/><path d="M8 5v3.4M8 11h.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  browser: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="3" y="4.5" width="18" height="15" rx="2.5" stroke="currentColor" stroke-width="1.75"/><path d="M3 9h18" stroke="currentColor" stroke-width="1.75"/><circle cx="6.2" cy="6.8" r="0.8" fill="currentColor"/><circle cx="8.8" cy="6.8" r="0.8" fill="currentColor"/></svg>'),
  link: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4L10.8 6.8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>'),
  building: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect x="4.5" y="4" width="15" height="16" rx="2" stroke="currentColor" stroke-width="1.75"/><path d="M9 8.5h1.5M13.5 8.5H15M9 12.5h1.5M13.5 12.5H15M10.5 20v-3.5h3V20" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  alertLg: raw('<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.75"/><path d="M12 8v4.5M12 16h.01" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  logout: raw('<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6 2.8H4a1.5 1.5 0 0 0-1.5 1.5v7.4A1.5 1.5 0 0 0 4 13.2h2M10.2 11L13.2 8L10.2 5M13 8H6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  sliders: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg-surface)" stroke="currentColor" stroke-width="1.5"/><circle cx="10.5" cy="8" r="1.4" fill="var(--bg-surface)" stroke="currentColor" stroke-width="1.5"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg-surface)" stroke="currentColor" stroke-width="1.5"/></svg>'),
  close: raw('<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  bot: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="4" width="11" height="8.5" rx="2.5" stroke="currentColor" stroke-width="1.5"/><path d="M8 2v2M5.8 8.2h.01M10.2 8.2h.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  bell: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M4.2 6.8a3.8 3.8 0 1 1 7.6 0c0 2.5.8 3.6 1.4 4.2H2.8c.6-.6 1.4-1.7 1.4-4.2ZM6.6 13a1.6 1.6 0 0 0 2.8 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  webSliders: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg-panel)" stroke="currentColor" stroke-width="1.5"/><circle cx="10.5" cy="8" r="1.4" fill="var(--bg-panel)" stroke="currentColor" stroke-width="1.5"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg-panel)" stroke="currentColor" stroke-width="1.5"/></svg>'),
  webAlert: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.5"/><path d="M8 5v3.4M8 11h.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  user: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="5.5" r="2.6" stroke="currentColor" stroke-width="1.5"/><path d="M3.2 13.2a5 5 0 0 1 9.6 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  star: raw('<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M8 2.4l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.1 4.6 12.9l.7-3.8-2.8-2.7 3.8-.5L8 2.4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'),
  plus: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  webClose: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  chevron: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4.5 6.2L8 9.7L11.5 6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  eye: raw('<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M1.8 8s2.2-4 6.2-4 6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.7" stroke="currentColor" stroke-width="1.5"/></svg>'),
  webRefresh: raw('<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M13 8A5 5 0 1 1 11.4 4.3M13 3.2V5.8H10.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  dm: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 4.2A1.7 1.7 0 0 1 4.7 2.5h6.6A1.7 1.7 0 0 1 13 4.2v5.1A1.7 1.7 0 0 1 11.3 11H6.5l-2.8 2.2V11H4.7A1.7 1.7 0 0 1 3 9.3V4.2z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  group: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="6" cy="6" r="2.1" stroke="currentColor" stroke-width="1.5"/><path d="M2.5 12.5a3.7 3.7 0 0 1 7 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="11.2" cy="6.6" r="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 12.5a3 3 0 0 1 3.2-2.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  chevronUp: raw('<svg width="11" height="11" viewBox="0 0 16 16" fill="none"><path d="M4.5 9.8L8 6.3L11.5 9.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  modeOff: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M12.6 10.2A5.2 5.2 0 0 1 5.8 3.4a5.2 5.2 0 1 0 6.8 6.8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'),
  modeCopilot: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.5"/><path d="M10.4 5.6L9 9l-3.4 1.4L7 7l3.4-1.4Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'),
  modeAuto: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M9 2L3.8 8.8H8L7 14l5.2-6.8H8L9 2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>'),
  webLock: raw('<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="3.5" y="7.2" width="9" height="6.3" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7.2V5.4a2.5 2.5 0 0 1 5 0v1.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'),
  at: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="2.5" stroke="currentColor" stroke-width="1.5"/><path d="M10.5 8v.6a1.7 1.7 0 0 0 3.3.5A6 6 0 1 0 11 13.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  mail: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2.3" y="3.5" width="11.4" height="9" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M2.8 4.4L8 8.5l5.2-4.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  calendar: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="3.5" width="11" height="10" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 2.2v2.4M10.5 2.2v2.4M2.5 6.8h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  stamp: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="3" y="2.5" width="10" height="11" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 6.2h5M5.5 9.2l1.6 1.5 3.4-3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  todo: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2.8" y="2.8" width="10.4" height="10.4" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 8.1l1.7 1.7 3.3-3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
  video: raw('<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="2.3" y="4.2" width="7.8" height="7.6" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M10.2 6.8l3.5-2v6.4l-3.5-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
}
/** 二维码还剩多久，几分几秒。 @param {number} until @param {number} now */
export const left = (until, now = Date.now()) => { const s = Math.max(0, Math.round((until - now) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
/** 名字要现拼的那几句（八种事件、三种模式）：前半截写在调用的地方，自动检查照它找。 @param {string} head @param {string} id @param {Record<string, unknown>} [p] */
export const tOf = (head, id, p) => t(/** @type {Key} */ (head + id), p)
/** 一句话里有一段要带样子（加粗的名字）：那一段照网页代码放，别的字照常转义。 @param {Key} k @param {Record<string, unknown>} p */
export function tHtml(k, p) {
  const parts = /** @type {Raw[]} */ ([]), text = t(k, Object.fromEntries(Object.entries(p).map(([n, v]) => [n, v instanceof Raw ? `\u0001${parts.push(v) - 1}\u0001` : v])))
  return raw(put(text).replace(/\u0001(\d+)\u0001/g, (_, i) => parts[Number(i)]?.s ?? ''))
}
/** 发给同事的一段话。只写名字：钉钉里按名字找得到，按编号找不到。 @param {string} name */
export const forColleague = (name) => t('ui.forColleague', { name })
const EVENT_IDS = /** @type {const} */ (['dm', 'group', 'at', 'mail', 'calendar', 'stamp', 'todo', 'video'])
/** 个人事件的八个开关：编号（也是图标的名字）、名字、说明。照现在的语言现写，所以要调用。 */
export const EVENTS = () => EVENT_IDS.map((id) => /** @type {const} */ ([id, tOf('ui.event.name.', id), tOf('ui.event.desc.', id)]))
const MODE_IDS = /** @type {const} */ ([['off', 'modeOff'], ['copilot', 'modeCopilot'], ['auto', 'modeAuto']])
/** 一种模式叫什么。 @param {string} id */
export const modeName = (id) => tOf('mode.', id)
/** 三种模式：编号、名字、什么时候用、面板里的短说明、网页里的说明、图标。照现在的语言现写，所以要调用。 */
export const MODES = () => MODE_IDS.map(([id, icon]) => /** @type {const} */ ([id, modeName(id), tOf('ui.mode.scene.', id), tOf('ui.mode.short.', id), tOf('ui.mode.long.', id), icon]))
/** 个人事件现在怎样，面板和网页都照这个说。at：login 没登录，choose 升级来的还没选 bot，stop 该监听却停着，off 默认，copilot、auto 正常开着。
 * failed 是要人处理的有几项；none 是全自动开着却一项都没收着；auth 是现在不能发，只提醒；others 是能换过去的 bot；pick 是下拉框里该选中的那一个。 @param {State} s @param {string} picked */
export function modeOf(s, picked = '') {
  const h = s.halt, bots = s.rows.filter((r) => !r.gone), failed = s.events.filter((e) => e.on && e.status === 'failed').length, bad = s.events.filter((e) => e.status === 'failed').length, going = s.events.some((e) => e.status === 'on' || e.status === 'opening')
  const cur = s.modeBot?.id ?? '', others = bots.filter((r) => r.botId !== cur && !r.paused), best = [picked, h?.why === 'paused' ? '' : cur, s.modeLast].find((id) => id && bots.some((r) => r.botId === id && !(h?.why === 'paused' && id === cur))) ?? (others[0] ?? bots[0])?.botId ?? ''
  const mode = h && h.why !== 'choose' ? h.mode : s.mode, none = mode === 'auto' && !h && bad > 0 && !going
  return { at: !s.login.who ? 'login' : h?.why === 'choose' ? 'choose' : h || none ? 'stop' : s.mode, mode, name: h?.name || s.modeBot?.name || '', halt: h, auth: h?.why === 'auth' || h?.why === 'denied' || h?.why === 'self', none, failed, bad, bots, others, pick: best }
}
/** 登录着几家时才一家一行；只有一家时，和从前一样。 @param {State} s */
export const several = (s) => s.companies.length > 1
/** 版本号，紧跟在插件名后面。没读到就写「v?」，不写猜的。 @param {string} v */
export const versionOf = (v) => html`<span class="plugin-version tabular">v${v || '?'}</span>`
/** 退出一家之前问的那一句。 @param {State} s @param {string} key */
export const leaveAsk = (s, key) => { const c = s.companies.find((x) => x.key === key); return c && several(s) ? t('ui.leave.one', { org: c.org, others: s.companies.filter((x) => x.key !== key).map((x) => x.org) }) : t('ui.leave.all') }
/** 整台电脑是全自动，这一家还只提醒时，停在「只提醒」上看到的。 @param {Company} c */
export const quietTip = (c) => (c.why || t('ui.quietTip'))
/** 没装 AI 技能时，在开模式的地方说一句。 */
export const needSkill = () => t('ui.needSkill')
/** 停着的那一句，整句，不带句号。 @param {ReturnType<typeof modeOf>} m */
export function stopped(m) {
  const why = m.halt?.why, name = m.name
  if (m.none) return t('ui.stopped.none', { n: m.bad })
  if (m.auth) return why === 'auth' ? t('ui.stopped.auth') : why === 'self' ? t('ui.stopped.self') : t('ui.stopped.denied')
  if (why === 'gone') return m.mode === 'auto' ? t('ui.stopped.goneAuto', { name }) : t('ui.stopped.goneCopilot', { name })
  return m.mode === 'auto' ? t('ui.stopped.pausedAuto', { name }) : t('ui.stopped.pausedCopilot', { name })
}

// ---------- 下面的要在页面里用 ----------
/** 只改有变化的地方：正在填的字、动画、鼠标停着的提示都不受影响。带 data-key 的按它对应。
 * @param {Element} box @param {{ toString(): string }} code */
export function draw(box, code) { const next = document.createElement('template'); next.innerHTML = String(code); children(box, next.content) }
/** @param {Node} n */
const keyOf = (n) => (n instanceof HTMLElement ? n.dataset.key ?? '' : '')
/** @param {Element} old @param {Element | DocumentFragment} next */
function children(old, next) {
  const keyed = new Map(Array.from(old.childNodes).filter(keyOf).map((n) => [keyOf(n), n])); let at = old.firstChild
  for (const n of Array.from(next.childNodes)) {
    const k = keyOf(n), m = k ? keyed.get(k) ?? null : at
    if (!m || m.nodeName !== n.nodeName || keyOf(m) !== k) { old.insertBefore(n, at); continue }
    if (at && m === at) at = at.nextSibling; else old.insertBefore(m, at)
    if (m instanceof Element && n instanceof Element) { attributes(m, n); children(m, n) } else if (m.nodeValue !== n.nodeValue) m.nodeValue = n.nodeValue
  }
  while (at) { const x = at.nextSibling; at.remove(); at = x }
}
/** @param {Element} old @param {Element} next */
function attributes(old, next) {
  for (const a of Array.from(old.attributes)) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name)
  for (const a of Array.from(next.attributes)) if (old.getAttribute(a.name) !== a.value) { old.setAttribute(a.name, a.value); if (a.name === 'selected' && old instanceof HTMLOptionElement) old.selected = true }
}
let toastTimer = 0
/** @param {string} text */
export function toast(text) { const box = document.getElementById('toast'); if (!box || !text) return; box.textContent = text; box.classList.add('show'); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => box.classList.remove('show'), 2600) }
/** 面板里不让用新的复制办法，所以用老办法：放进一个看不见的框，选中，复制。 @param {string} text @param {Element} btn */
export function copy(text, btn) {
  const box = document.createElement('textarea'); box.value = text; box.setAttribute('readonly', ''); box.className = 'copy-box'; document.body.append(box); box.select()
  const ok = document.execCommand('copy'); box.remove(); if (btn instanceof HTMLElement) btn.focus({ preventScroll: true })
  if (!ok) { console.error('没复制成：execCommand 返回 false'); toast(t('ui.copyFailed')); return }
  const was = btn.innerHTML; btn.classList.add('copied'); btn.innerHTML = String(html`${ICONS.check}<span>${t('ui.copied')}</span>`); setTimeout(() => { btn.classList.remove('copied'); btn.innerHTML = was }, 1400)
}
/** 页面自己的语言标记和标题，照现在的语言。换了语言再调一次。 @param {string} title */
export function dress(title) { document.documentElement.lang = lang() === 'zh' ? 'zh-CN' : 'en'; document.title = title }
/** 悬停或用键盘停到带 data-tip 的东西上，显示提示；一滚动或按 Esc 就收起。总在 box 里面，不会被切掉。先往上弹，上面不够高才翻到下面。 @param {HTMLElement} box */
export function tips(box) {
  const tip = /** @type {HTMLElement} */ (document.getElementById('tooltip')); let on = /** @type {Element | null} */ (null)
  const hide = () => { on = null; tip.classList.remove('show') }
  const show = (/** @type {Event} */ e) => {
    const el = e.target instanceof Element ? e.target.closest('[data-tip]') : null; if (!el) { hide(); return } if (el === on) return
    on = el; tip.textContent = el.getAttribute('data-tip'); tip.style.left = '0px'; tip.style.top = '0px'; tip.classList.add('show'); const b = box === document.body ? new DOMRect(0, 0, innerWidth, innerHeight) : box.getBoundingClientRect(), r = el.getBoundingClientRect(), size = tip.getBoundingClientRect()
    const x = r.left - b.left + r.width / 2 - size.width / 2, room = r.top - b.top, above = room - size.height - 8, y = room < 44 || above < 8 ? r.bottom - b.top + 8 : above
    tip.style.left = `${Math.max(8, Math.min(b.width - size.width - 8, x))}px`; tip.style.top = `${Math.max(8, Math.min(b.height - size.height - 8, y))}px`
  }
  box.addEventListener('mouseover', show); box.addEventListener('focusin', show); box.addEventListener('focusout', hide); box.addEventListener('mouseleave', hide); box.addEventListener('click', hide)
  box.addEventListener('scroll', hide, true); document.addEventListener('scroll', hide); document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide() })
}
/** 换 bot 没换成：下拉框回到原来那个。 @param {HTMLSelectElement} el */
export const unpick = (el) => { const o = Array.from(el.options).find((x) => x.hasAttribute('selected')); if (o) o.selected = true }
/** 用上下左右键在一组按钮里走，到头了绕回来。 @param {KeyboardEvent} e @param {Element} group */
export function arrows(e, group) {
  const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0; if (!step) return
  const all = /** @type {HTMLElement[]} */ (Array.from(group.querySelectorAll('button:not(:disabled)'))), at = all.findIndex((b) => b === document.activeElement)
  e.preventDefault(); all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length]?.focus()
}
