// 每个可选配置项：是什么、默认值、允许的范围。检查配置、面板、说明书都以这里为准。
/** 谁可以找这个机器人：只有主人 / 名单里的人 / 所有人。 */
export const WHO = { owner: '只有主人', list: '主人和名单里的人', everyone: '所有人' } as const
export type Who = keyof typeof WHO
/** 范围外的人来找时：回一句话 / 不回。 */
export const OUTSIDE = { reply: '回一句话', silent: '不回' } as const
export type Outside = keyof typeof OUTSIDE
/** 谁可以让它往钉钉发图片和文件。范围放到「所有人」时，名单外的人也只收得到文字。 */
export const FILES = { owner: '只有主人', list: '主人和名单里的人' } as const
export type Files = keyof typeof FILES
/** 每个绑定各有一份，这里是新绑定的默认值。默认取最窄的范围，要放宽由使用者自己选。 */
export const ACCESS_DEFAULTS: { who: Who; files: Files; outside: Outside; reply: string } = { who: 'owner', files: 'list', outside: 'reply', reply: '抱歉，您不在我的服务范围内，这条消息没有处理。' }
export const REPLY_MAX = 500
/** 扫码只给出主人的 ID，不给姓名。先用这个占位，等主人发来第一条消息，再换成真名字。 */
export const SCANNER = '扫码的人'
/** 上面「最多交给 bot 几次」按多长时间算。 */
export const LIMIT_MINUTES = 10
/** 从窄到宽。换到更宽的才要确认。 */
const WIDTH: Record<Who, number> = { owner: 0, list: 1, everyone: 2 }
export const wider = (to: Who, from: Who): boolean => WIDTH[to] > WIDTH[from]
/** 下面这些是整个插件共用的。 */
export type Options = {
  quietSeconds: number; holdSeconds: number; askLimit: number; keepDays: number; maxFileMB: number; personalDays: number; urgentSeconds: number; slowMinutes: number; autoLimit: number
  logDays: number; apiBase: string; scanBase: string; orcaCli: string; dwsCli: string; npmBase: string
}
/** note 是网页上「?」里的话，空的就没有「?」；inPanel 的能在网页上改。 */
type Field<V> = { label: string; note: string; def: V; inPanel: boolean; unit?: string } & (V extends number ? { min: number; max: number } : { maxLength: number; allowEmpty?: boolean; check?: (v: string) => string })

/** 密钥会发往这个地址，所以只许 https；本机地址留给测试用。 */
function apiBaseProblem(v: string): string {
  try {
    const u = new URL(v), local = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? '' : '必须以 https:// 开头'
  } catch { return '不是正确的网址' }
}
export const FIELDS: { [K in keyof Options]: Field<Options[K]> } = {
  quietSeconds: { label: '连着发的消息，隔几秒算发完', note: '对方连续发多句时，停顿超过这个秒数再合在一起交给 bot', unit: '秒', def: 4, min: 1, max: 60, inPanel: true },
  holdSeconds: { label: '话没说完时，最多等多久', note: 'bot 判断对方还没说完时，最多等待这么久就按已有内容回复', unit: '秒', def: 60, min: 10, max: 600, inPanel: true },
  askLimit: { label: `${LIMIT_MINUTES} 分钟里同一会话最多交给 bot 几次`, note: '防止刷屏；超过上限会提醒对方稍后再发', unit: '次', def: 20, min: 1, max: 200, inPanel: true },
  keepDays: { label: '消息记录和附件留几天', note: '只存在这台电脑上，到期自动清理', unit: '天', def: 7, min: 1, max: 365, inPanel: true },
  maxFileMB: { label: '附件最大多少', note: '超过这个大小的文件不会下载，会告知 bot', unit: 'MB', def: 20, min: 1, max: 200, inPanel: true },
  personalDays: { label: '个人事件留几天', note: '只存在这台电脑上，到期自动清理', unit: '天', def: 180, min: 1, max: 3650, inPanel: true },
  urgentSeconds: { label: '私聊、@我的、审批、会议，停几秒交给 bot', note: '', unit: '秒', def: 15, min: 1, max: 600, inPanel: true },
  slowMinutes: { label: '日历、待办、邮件、没 @ 的群消息，攒几分钟一起交', note: '', unit: '分钟', def: 5, min: 1, max: 240, inPanel: true },
  autoLimit: { label: '全自动时，同一会话一小时最多回几次', note: '', unit: '次', def: 5, min: 1, max: 60, inPanel: true },
  logDays: { label: '日志留几天', note: '单位：天。', def: 14, min: 1, max: 365, inPanel: false },
  apiBase: { label: '钉钉接口地址', note: '一般不用改。', def: 'https://api.dingtalk.com', maxLength: 200, check: apiBaseProblem, inPanel: false },
  scanBase: { label: '钉钉扫码和传文件的接口地址', note: '一般不用改。', def: 'https://oapi.dingtalk.com', maxLength: 200, check: apiBaseProblem, inPanel: false },
  orcaCli: { label: 'Orca 命令的位置', note: '留空就自动找。', def: '', maxLength: 1000, allowEmpty: true, inPanel: false },
  dwsCli: { label: '登录工具 dws 的位置', note: '留空就自动找，找不到就下载一份。', def: '', maxLength: 1000, allowEmpty: true, inPanel: false },
  npmBase: { label: '下载登录工具的地址', note: '一般不用改。', def: 'https://registry.npmmirror.com', maxLength: 200, check: apiBaseProblem, inPanel: false }
}
export const DEFAULTS = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.def])) as Options
export const isOption = (k: string): k is keyof Options => Object.hasOwn(FIELDS, k)

/** 不合格就返回原因，合格返回空字符串。 */
export function optionProblem(key: keyof Options, v: unknown): string {
  const f = FIELDS[key] as Field<number> | Field<string>
  if ('min' in f) return typeof v === 'number' && Number.isInteger(v) && v >= f.min && v <= f.max ? '' : `要填 ${f.min} 到 ${f.max} 之间的整数`
  if (typeof v !== 'string') return '要填文字'
  if (!f.allowEmpty && !v.trim()) return '不能是空的'
  if (v.length > f.maxLength) return `最多 ${f.maxLength} 个字`
  return f.check?.(v) ?? ''
}
