// 后台取文字的地方。文字本身在 ui/i18n 里，中英各一份，界面和后台共用。
// m 是「哪一句加参数」，交给界面、记进最近问题时用，换语言会跟着换；t 是马上照现在的语言写成字，用在发出去就不改的地方（写给 bot 的信、自动发到钉钉的话）；inZh 写成中文，日志用。
import { inZh, m, type Key, type Msg, type Text } from './ui/i18n/text.js'
export { ago, cat, clock, day, dot, dur, inZh, isMsg, lang, langOf, lasted, list, localize, m, say, semi, sent, setLang, t, time, when, type Key, type Lang, type Msg, type Text } from './ui/i18n/text.js'
/** 要说给人听的错误。message 是中文，日志照旧；told 是哪一句，界面照现在的语言说。 */
export class Told extends Error { constructor(readonly told: Msg, options?: ErrorOptions) { super(inZh(told), options) } }
export const told = (k: Key, p?: Record<string, unknown>): Told => new Told(m(k, p))
/** 一个错误怎么说给人听：自己抛的照现在的语言说，别的照它的原话。 */
export const whyOf = (e: unknown): Text => (e instanceof Told ? e.told : e instanceof Error ? e.message : String(e))
/** 只写进日志的字。日志不跟界面语言走，所以留着中文；自动检查认这个名字。 */
export const forLog = (s: string): string => s
/** 必须是中文的字：照着认 dws 和钉钉的中文原话、认旧版写下的记号。不是给人看的；自动检查认这个名字。 */
export const zhOnly = (s: string): string => s
