// 界面（Orca 面板、本机网页）和后台说话的格式。密钥只从网页进来（手动连接用得到），从不出去。
import type { Health, Overall, Problem } from './checks'
import type { Status } from './dingtalk/registration'
import type { Halt, Kind, Mode } from './events'
import type { Files, Options, Outside, Who } from './fields'
import type { Issue } from './issues'
/** 人只给名字，key 是算出来的代号，不是钉钉 ID。 */
export type Person = { key: string; name: string }
export type Connection = {
  id: string; robotName: string; /** 名字是不是钉钉里的真名字；手动连上的不知道叫什么。 */ named: boolean; /** 给「复制 ID」用的完整编号。 */ robotId: string
  health: Health; ownerName: string; confirmed: boolean; who: Who; files: Files; list: Person[]; outside: Outside; reply: string; live: Traffic | null
}
/** 收发的情况。时间都是毫秒，0 就是没有。没在收发时整个为空。 */
export type Traffic = {
  since: number; lastAt: number
  /** 现在断着的话，从什么时候起；最近 24 小时断过几次、一共多少秒。 */
  downSince: number; downTimes: number; downSeconds: number
  waiting: number; waitingSince: number; trouble: { text: string; at: number } | null
  /** 认主人的口令，要的时候才有。 */
  code: { code: string; until: number } | null
  /** 最近来找过、但不在名单里的人。 */
  strangers: (Person & { at: number })[]
}
/** 一个 bot 一行。gone：bot 已经被删了，只剩连接。foundAt：开着的时候新发现的，记下时间；本来就有的是 0。 */
export type BotRow = { botId: string; botName: string; paused: boolean; gone: boolean; foundAt: number; connection: Connection | null }
/** 正在进行、或者刚结束的一次扫码。STARTING 是正在要二维码。qr 在等扫和过期的时候有。 */
export type Scan = { n: number; botId: string; botName: string; status: Status | 'STARTING'; qr: { size: number; path: string } | null; expiresAt: number; message: string; /** 连好了，但清掉过名单之类的：写一句给人看。 */ note: string }
/** 登录的每一步。ENV 找登录工具，TOOL 没有就下载，CODE 要二维码，WAITING 等人扫。DENIED 是公司没开通，LIMITED 是公司开了但没给这个人；message 是钉钉的原话，admin 是管理员的名字，不知道就是空的。
 * 在浏览器里登录的（web）：BROWSER 等人登录，UNOPENED 浏览器没打开、link 是要复制的网址，APPLY 公司没开通、等人申请或者换一家，APPROVING 等管理员批，UNAPPROVED 等到时间了还没批。 */
export type LoginStep = { n: number; web: boolean; link: string; status: 'ENV' | 'TOOL' | 'CODE' | 'WAITING' | 'BROWSER' | 'UNOPENED' | 'APPLY' | 'APPROVING' | 'UNAPPROVED' | 'SUCCESS' | 'EXPIRED' | 'OFFLINE' | 'DENIED' | 'LIMITED' | 'ERROR'; qr: Scan['qr']; expiresAt: number; admin: string; message: string }
/** 这台电脑上的钉钉登录，所有 bot 共用。who 是登录着的人；checked 之前还不知道有没有登录。 */
export type Login = { checked: boolean; who: { name: string; org: string } | null; step: LoginStep | null }
/** 个人事件的一个开关。on 是想开着；没开成时 why 写原因。lastAt 是最近一次收到的时间，0 是没有。 */
export type EventRow = { id: Kind; status: 'off' | 'opening' | 'on' | 'failed'; on: boolean; why: string; lastAt: number }
/** 面板停在哪一屏。放在后台，因为 Orca 里换一下标签页，面板就会整个重来。 */
export type View = { at: 'list' } | { at: 'login' } | { at: 'connect'; botId: string }
export type State = {
  checking: boolean; checkedAt: number; overall: Overall; problems: Problem[]; canKeep: boolean
  rows: BotRow[]; scan: Scan | null; view: View; login: Login; issues: Issue[]
  events: EventRow[]; /** 个人事件是哪一种模式，交给哪个 bot。 */ mode: Mode; modeBot: { id: string; name: string } | null; /** 最近一次选的 bot。 */ modeLast: string; /** 该监听却停着的原因。 */ halt: Halt | null; /** 个人事件存在哪，没存过就是空的。 */ personal: string
  /** 有凭据、但没交给任何 bot 的机器人（旧版可以只存凭据）。 */
  spare: { id: string; robotName: string }[]
  options: Options; root: string
}
export type Done = { ok: boolean; message: string }
/** 浏览器没打开时，url 给面板，改用 Orca 自带的办法打开。 */
export type Opened = Done & { url?: string }
/** 网页上每一项数值设置怎么画。 */
export type FieldView = { key: string; label: string; note: string; unit: string; def: number; min: number; max: number }
/** 两边都能用的操作。 */
export type Actions = {
  'check.run': { output: Done }
  'connection.remove': { input: { id: string }; output: Done }
  'login.out': { output: Done }
  /** 换模式。副驾驶和全自动要给 bot；已经开着时也用来换 bot。换成全自动要 agreed。 */
  'event.mode': { input: { mode: string; botId?: string; agreed?: boolean }; output: Done }
}
/** 只有面板用。 */
export type PanelActions = {
  'state.get': { output: State }
  /** 面板还开着。开着的时候，看 bot 有没有变化要勤一点。 */
  'panel.here': { output: null }
  'connect.scan': { input: { botId: string }; output: Done }
  /** 取消，或者看完结果收起来。 */
  'connect.cancel': { output: Done }
  'view.set': { input: View; output: null }
  'web.open': { input: { tab?: string; bot?: string }; output: Opened }
  'scan.open': { output: Opened }
  /** 开始登录，也用来换一个码、重试、换账号。已经登录着的，新的成功了才退掉旧的。 */
  'login.start': { input: { web?: boolean }; output: Done }
  /** 不登了，或者看完结果收起来。 */
  'login.close': { output: null }
  'login.open': { output: Opened }
}
/** 只有网页用。connection.save 只给要改的那几项。 */
export type WebActions = {
  'connect.manual': { input: { botId: string; clientId: string; clientSecret: string }; output: Done }
  'connect.spare': { input: { botId: string; id: string }; output: Done }
  'connection.save': { input: { id: string; who?: string; files?: string; outside?: string; reply?: string; agreed?: boolean }; output: Done }
  'person.add': { input: { id: string; key: string }; output: Done }
  'person.remove': { input: { id: string; key: string }; output: Done }
  'owner.code': { input: { id: string }; output: Done }
  'issues.clear': { output: Done }
  'options.save': { input: { values: Record<string, string> }; output: Done }
  /** 打开、关闭一个个人事件的开关；没开成的再开一次也用它。 */
  'event.set': { input: { id: string; on: boolean }; output: Done }
  /** personal：收到的个人事件也删掉。 */
  'wipe.all': { input: { agreed: boolean; personal?: boolean }; output: Done }
}
declare module 'orca' {
  interface PluginRequests extends Actions, PanelActions {}
  interface PluginPanelEvents { 'state.changed': State }
}
