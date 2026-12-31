// 每个可选配置项：是什么、默认值、允许的范围。检查配置、面板、说明书都以这里为准。
import { isLanguage, type Language } from './lang'
import { m, zhOnly, type Text } from './text'
/** 谁可以让它往钉钉发图片和文件。名单外的人只收得到文字。 */
export const FILES = { owner: true, list: true } as const
export type Files = keyof typeof FILES
/** 每个绑定各有一份，这里是新绑定的默认值。 */
export const ACCESS_DEFAULTS: { files: Files } = { files: 'list' }
/** 扫码只给出主人的 ID，不给姓名。先用这个占位，等主人发来第一条消息，再换成真名字。 */
export const SCANNER = zhOnly('扫码的人')
/** 上面「最多交给 bot 几次」按多长时间算。 */
export const LIMIT_MINUTES = 10
/** 下面这些是整个插件共用的。 */
export type Options = {
  quietSeconds: number; holdSeconds: number; askLimit: number; keepDays: number; maxFileMB: number; personalDays: number; urgentSeconds: number; slowMinutes: number; autoLimit: number
  logDays: number; apiBase: string; scanBase: string; orcaCli: string; dwsCli: string; npmBase: string
  /** 界面语言：auto 跟随 Orca，zh 中文，en 英文。 */ language: Language
}
/** note 是网页上「?」里的话，空的就没有「?」；inPanel 的能在网页上改。 */
type Field<V> = { label: Text; note: Text; def: V; inPanel: boolean; unit?: Text } & (V extends number ? { min: number; max: number } : { maxLength: number; allowEmpty?: boolean; check?: (v: string) => Text })

/** 密钥会发往这个地址，所以只许 https；本机地址留给测试用。 */
function apiBaseProblem(v: string): Text {
  try {
    const u = new URL(v), local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? '' : m('fields.bad.https')
  } catch { return m('fields.bad.url') }
}
const SECONDS = m('fields.unit.seconds'), TIMES = m('fields.unit.times'), DAYS = m('fields.unit.days'), MINUTES = m('fields.unit.minutes'), LOCAL = m('fields.note.local'), RARELY = m('fields.note.rarely')
export const FIELDS: { [K in keyof Options]: Field<Options[K]> } = {
  quietSeconds: { label: m('fields.quietSeconds.label'), note: m('fields.quietSeconds.note'), unit: SECONDS, def: 4, min: 1, max: 60, inPanel: true },
  holdSeconds: { label: m('fields.holdSeconds.label'), note: m('fields.holdSeconds.note'), unit: SECONDS, def: 60, min: 10, max: 600, inPanel: true },
  askLimit: { label: m('fields.askLimit.label', { n: LIMIT_MINUTES }), note: m('fields.askLimit.note'), unit: TIMES, def: 20, min: 1, max: 200, inPanel: true },
  keepDays: { label: m('fields.keepDays.label'), note: LOCAL, unit: DAYS, def: 7, min: 1, max: 365, inPanel: true },
  maxFileMB: { label: m('fields.maxFileMB.label'), note: m('fields.maxFileMB.note'), unit: 'MB', def: 20, min: 1, max: 200, inPanel: true },
  personalDays: { label: m('fields.personalDays.label'), note: LOCAL, unit: DAYS, def: 180, min: 1, max: 3650, inPanel: true },
  urgentSeconds: { label: m('fields.urgentSeconds.label'), note: '', unit: SECONDS, def: 15, min: 1, max: 600, inPanel: true },
  slowMinutes: { label: m('fields.slowMinutes.label'), note: '', unit: MINUTES, def: 5, min: 1, max: 240, inPanel: true },
  autoLimit: { label: m('fields.autoLimit.label'), note: '', unit: TIMES, def: 5, min: 1, max: 60, inPanel: true },
  logDays: { label: m('fields.logDays.label'), note: m('fields.logDays.note'), def: 14, min: 1, max: 365, inPanel: false },
  apiBase: { label: m('fields.apiBase.label'), note: RARELY, def: 'https://api.dingtalk.com', maxLength: 200, check: apiBaseProblem, inPanel: false },
  scanBase: { label: m('fields.scanBase.label'), note: RARELY, def: 'https://oapi.dingtalk.com', maxLength: 200, check: apiBaseProblem, inPanel: false },
  orcaCli: { label: m('fields.orcaCli.label'), note: m('fields.orcaCli.note'), def: '', maxLength: 1000, allowEmpty: true, inPanel: false },
  dwsCli: { label: m('fields.dwsCli.label'), note: m('fields.dwsCli.note'), def: '', maxLength: 1000, allowEmpty: true, inPanel: false },
  npmBase: { label: m('fields.npmBase.label'), note: RARELY, def: 'https://registry.npmmirror.com', maxLength: 200, check: apiBaseProblem, inPanel: false },
  language: { label: m('fields.language.label'), note: m('fields.language.note'), def: 'auto', maxLength: 4, check: (v) => (isLanguage(v) ? '' : m('fields.bad.language')), inPanel: false }
}
export const DEFAULTS = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.def])) as Options
export const isOption = (k: string): k is keyof Options => Object.hasOwn(FIELDS, k)

/** 不合格就返回原因，合格返回空字符串。 */
export function optionProblem(key: keyof Options, v: unknown): Text {
  const f = FIELDS[key] as Field<number> | Field<string>
  if ('min' in f) return typeof v === 'number' && Number.isInteger(v) && v >= f.min && v <= f.max ? '' : m('fields.bad.range', { min: f.min, max: f.max })
  if (typeof v !== 'string') return m('fields.bad.text')
  if (!f.allowEmpty && !v.trim()) return m('fields.bad.empty')
  if (v.length > f.maxLength) return m('fields.bad.long', { n: f.maxLength })
  return f.check?.(v) ?? ''
}
