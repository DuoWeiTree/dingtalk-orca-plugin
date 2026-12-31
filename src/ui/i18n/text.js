// 界面语言。文字集中放在 zh.js 和 en.js，两份的名字和参数一样；面板、本机网页、后台都从这里取。
// 后台交给界面的是「哪一句加参数」，界面收到以后照现在的语言写出来，所以换语言时正显示着的状态和错误会跟着换。
// 这个文件不碰页面、不联网，后台和自动测试直接用。
import en from './en.js'
import zh from './zh.js'

/** @typedef {'zh' | 'en'} Lang */
/** @typedef {keyof typeof zh} Key */
/** 哪一句，加参数。参数可以是字、数、另一句，或者一串。 @typedef {{ k: string; p?: Record<string, unknown> }} Msg */
/** 给人看的一段：已经写好的字（别人起的名字、系统的原话、旧版存下的记录），或者「哪一句加参数」。 @typedef {string | Msg} Text */

const ALL = /** @type {Record<Lang, Record<string, string>>} */ ({ zh, en })
/** 现在用哪种语言。后台和每个页面各有一份；没定之前是中文。 */
let now = /** @type {Lang} */ ('zh')
/** @param {unknown} l */
export const setLang = (l) => { now = l === 'en' ? 'en' : 'zh' }
export const lang = () => now
/** 语言标记是哪一种：zh 开头的是中文，别的都是英文。 @param {unknown} tag @returns {Lang} */
export const langOf = (tag) => (/^zh/i.test(String(tag ?? '').trim()) ? 'zh' : 'en')

/** 后台用的那一种带 toString：万一被直接拼进一句话里，写出来的也是字，不是 [object Object]。交给界面以后只剩 k 和 p。 */
class Said {
  /** @param {string} k @param {Record<string, unknown>} [p] */
  constructor(k, p) { this.k = k; if (p) this.p = p }
  toString() { return say(this) }
}
/** 哪一句加参数，先不写成字。 @param {Key} k @param {Record<string, unknown>} [p] @returns {Msg} */
export const m = (k, p) => new Said(k, p)
/** @param {unknown} v @returns {v is Msg} */
export const isMsg = (v) => { if (typeof v !== 'object' || v === null || typeof (/** @type {Msg} */ (v)).k !== 'string') return false; const keys = Object.keys(v); return keys.length <= 2 && keys.every((x) => x === 'k' || x === 'p') }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (/** @type {number} */ n) => String(n).padStart(2, '0')
/** 几点几分，两种语言都用 24 小时。 @param {number} t */
export const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}` }
/** 几月几日。 @param {number} t @param {Lang} l */
export const day = (t, l = now) => { const d = new Date(t); return l === 'zh' ? `${d.getMonth() + 1} 月 ${d.getDate()} 日` : `${MONTHS[d.getMonth()]} ${d.getDate()}` }
/** 今天的只写几点；昨天写「昨天」；再早写日期。 @param {number} t @param {number} at @param {Lang} l */
export function when(t, at = Date.now(), l = now) {
  const start = (/** @type {number} */ x) => new Date(x).setHours(0, 0, 0, 0), d = Math.round((start(at) - start(t)) / 86400000)
  return say({ k: d === 0 ? 'time.today' : d === 1 ? 'time.yesterday' : 'time.on', p: { day: day(t, l), clock: clock(t) } }, l)
}
/** 持续了多久，给的是秒。 @param {number} s @param {Lang} l */
export function lasted(s, l = now) {
  const one = (/** @type {string} */ k, /** @type {Record<string, unknown>} */ p) => say({ k, p }, l)
  if (s < 60) return one('time.seconds', { n: Math.max(0, Math.round(s)) })
  const mins = Math.floor(s / 60), h = Math.floor(mins / 60), d = Math.floor(h / 24)
  return mins < 60 ? one('time.minutes', { n: mins }) : h < 24 ? (mins % 60 ? one('time.hoursMinutes', { h, m: mins % 60 }) : one('time.hours', { n: h })) : h % 24 ? one('time.daysHours', { d, h: h % 24 }) : one('time.days', { n: d })
}
/** 多久以前：一分钟内是刚刚，一小时内是几分钟前，再早写时间。 @param {number} t @param {number} at @param {Lang} l */
export const ago = (t, at = Date.now(), l = now) => (at - t < 60000 ? say({ k: 'time.justNow' }, l) : at - t < 3600000 ? say({ k: 'time.minutesAgo', p: { n: Math.floor((at - t) / 60000) } }, l) : when(t, at, l))

const HOLE = /\{(\w+)(?:\|([^{}|]*)\|([^{}]*))?\}/g
/** 几个连着写的办法：$list 是并列的几样，$semi 是几句并列的话，$sent 是前后两句，$cat 直接接上，$dot 是结尾补句号。
 * 带时间的：$day 几月几日，$clock 几点几分，$when 今天昨天或日期加几点，$ago 多久以前，$lasted 持续多久（秒）。 */
const JOIN = new Set(['$list', '$semi', '$sent', '$cat'])
/** 一句话到这里算完：已经有句号、问号、叹号的不再补。 */
const ENDED = /[。！？.!?]$/
/** 照语言 l 把一段写成字。字和数原样；一串是并列的几样；没有这一句就写出它的名字，自动检查会查出来。
 * 句子里 {名字} 换成参数；{n|单数|复数} 看 n 是不是 1 来选词。 @param {unknown} v @param {Lang} l @returns {string} */
export function say(v, l = now) {
  if (v === null || v === undefined || v === false) return ''
  if (Array.isArray(v)) return v.map((x) => say(x, l)).filter(Boolean).join(ALL[l].$list)
  if (!isMsg(v)) return String(v)
  const p = v.p ?? {}, t = Number(p.t)
  if (JOIN.has(v.k)) return (Array.isArray(p.items) ? p.items : []).map((x) => say(x, l)).filter(Boolean).join(ALL[l][v.k])
  if (v.k === '$dot') { const s = say(p.x, l); return !s || ENDED.test(s) ? s : s + ALL[l].$dot }
  if (v.k === '$day') return day(t, l); if (v.k === '$clock') return clock(t); if (v.k === '$when') return when(t, Date.now(), l); if (v.k === '$ago') return ago(t, Date.now(), l); if (v.k === '$lasted') return lasted(Number(p.s), l)
  const text = ALL[l][v.k] ?? ALL.zh[v.k]; if (text === undefined) return v.k
  return text.replace(HOLE, (_, name, one, other) => (one === undefined ? say(p[name], l) : Number(p[name]) === 1 ? one : other))
}
/** 照现在的语言，马上写成字。用在发出去就不改的地方：写给 bot 的信、自动发到钉钉的话。 @param {Key} k @param {Record<string, unknown>} [p] */
export const t = (k, p) => say({ k, p })
/** 写成中文。日志用：日志不跟界面语言走。 @param {unknown} v */
export const inZh = (v) => say(v, 'zh')
/** 并列的几样：中文用顿号，英文用逗号。 @param {unknown[]} items @returns {Msg} */
export const list = (items) => new Said('$list', { items })
/** 并列的几句：中文用分号。 @param {unknown[]} items @returns {Msg} */
export const semi = (items) => new Said('$semi', { items })
/** 前后几句，每句自己带着句号：英文中间空一格。空的跳过。 @param {...unknown} items @returns {Msg} */
export const sent = (...items) => new Said('$sent', { items })
/** 结尾补上句号：已经有的不补，空的还是空。 @param {unknown} x @returns {Msg} */
export const dot = (x) => new Said('$dot', { x })
/** 直接接上，中间什么都不加。 @param {...unknown} items @returns {Msg} */
export const cat = (...items) => new Said('$cat', { items })
/** 带时间的参数，写的时候才照语言排。 @param {'$day' | '$clock' | '$when' | '$ago'} k @param {number} at @returns {Msg} */
export const time = (k, at) => new Said(k, { t: at })
/** 持续多久（秒），写的时候才照语言排。 @param {number} s @returns {Msg} */
export const dur = (s) => new Said('$lasted', { s })
/** 把后台给的东西里每一处「哪一句加参数」都写成字，别的原样。界面收到情况、收到操作的结果时用。 @template T @param {T} x @param {Lang} l @returns {import('../../protocol').Shown<T>} */
export function localize(x, l = now) {
  /** @param {unknown} v @returns {unknown} */
  const walk = (v) => (isMsg(v) ? say(v, l) : Array.isArray(v) ? v.map(walk) : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).map(([k, y]) => [k, walk(y)])) : v)
  return /** @type {import('../../protocol').Shown<T>} */ (walk(x))
}
