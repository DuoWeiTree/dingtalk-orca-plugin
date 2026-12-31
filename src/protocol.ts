// 界面（Orca 面板、本机网页）和后台说话的格式。密钥只从网页进来（手动连接用得到），从不出去。
import type { Health, Overall, Problem } from './checks'
import type { AiView } from './ai'
import type { Status } from './dingtalk/registration'
import type { Offer } from './dws'
import type { Halt, Kind, Mode } from './events'
import type { Files, Options } from './fields'
import type { Issue } from './issues'
import type { Language } from './lang'
import type { Lang, Msg, Text } from './text'
/** 界面收到以后的样子：每一处「哪一句加参数」都已经照现在的语言写成了字。 */
export type Shown<T> = T extends Msg ? string : T extends string | number | boolean | null | undefined ? T : T extends (infer U)[] ? Shown<U>[] : { [K in keyof T]: Shown<T[K]> }
/** 人只给名字，key 是算出来的代号，不是钉钉 ID。 */
export type Person = { key: string; name: string }
export type Connection = {
  id: string; robotName: Text; /** 名字是不是钉钉里的真名字；手动连上的不知道叫什么。 */ named: boolean; /** 给「复制 ID」用的完整编号。 */ robotId: string
  health: Health; ownerName: string; files: Files; list: Person[]; live: Traffic | null
  /** 钉钉里谁能搜到它；没有机器人时是空的。 */ reach: Reach | null
}
/** 钉钉里谁能搜到它，写给人看的。busy 是正在读；note 是下面那一句，读不到的原因，或者要放开该找谁。 */
export type Reach = { busy: boolean; value: Text; note: Text }
/** 收发的情况。时间都是毫秒，0 就是没有。没在收发时整个为空。 */
export type Traffic = {
  since: number; lastAt: number
  /** 现在断着的话，从什么时候起；最近 24 小时断过几次、一共多少秒。 */
  downSince: number; downTimes: number; downSeconds: number
  waiting: number; waitingSince: number; trouble: { text: Text; at: number } | null
  /** 认主人的口令，要的时候才有。 */
  code: { code: string; until: number } | null
  /** 最近来找过、但不在名单里的人。 */
  strangers: (Person & { at: number })[]
}
/** 一个 bot 一行。gone：bot 已经被删了，只剩连接。foundAt：开着的时候新发现的，记下时间；本来就有的是 0。 */
export type BotRow = { botId: string; botName: string; paused: boolean; gone: boolean; foundAt: number; connection: Connection | null }
/** 正在进行、或者刚结束的一次扫码。STARTING 是正在要二维码。qr 在等扫和过期的时候有。 */
export type Scan = { n: number; botId: string; botName: string; status: Status | 'STARTING'; qr: { size: number; path: string } | null; expiresAt: number; message: Text; /** 连好了，但清掉过名单之类的：写一句给人看。 */ note: Text }
/** 登录的每一步。ENV 找登录工具，ASK 没有、问人要不要下载（要下载的是什么在 tool 里），TOOL 点了就下载，CODE 要二维码，WAITING 等人扫。DENIED 是公司没开通，LIMITED 是公司开了但没给这个人；message 是钉钉的原话，admin 是管理员的名字，不知道就是空的。
 * 在浏览器里登录的（web）：BROWSER 等人登录，UNOPENED 浏览器没打开、link 是要复制的网址，APPLY 公司没开通、等人申请或者换一家，APPROVING 等管理员批，UNAPPROVED 等到时间了还没批。 */
export type LoginStep = { n: number; web: boolean; link: string; tool: Offer | null; status: 'ENV' | 'ASK' | 'TOOL' | 'CODE' | 'WAITING' | 'BROWSER' | 'UNOPENED' | 'APPLY' | 'APPROVING' | 'UNAPPROVED' | 'SUCCESS' | 'EXPIRED' | 'OFFLINE' | 'DENIED' | 'LIMITED' | 'ERROR'; qr: Scan['qr']; expiresAt: number; admin: string; message: Text; /** 刚登录成的是谁。 */ who?: { name: string; org: string } }
/** 登录着的一家。key 是代号；current 是默认账号；expired 是登录过期了，要重新扫码。 */
export type Signed = { key: string; org: string; name: string; current: boolean; state: 'ok' | 'expired'; until: number }
/** 这台电脑上的钉钉登录，所有 bot 共用，可以同时有几家。who 是默认那一家的人；checked 之前还不知道有没有登录。 */
export type Login = { checked: boolean; who: { name: string; org: string } | null; all: Signed[]; step: LoginStep | null }
/** 个人事件的一个开关。on 是想开着；没开成时 why 写原因。lastAt 是最近一次收到的时间，0 是没有。 */
export type EventRow = { id: Kind; status: 'off' | 'opening' | 'on' | 'failed'; on: boolean; why: Text; lastAt: number }
/** 登录着的一家公司，和它的提醒现在怎样。expired：登录过期；watch：主人没关这一家；quiet：整台电脑是全自动，这一家还只提醒；state：off 不收，stopped 该收却停了（原因在 why，act 是点一下能做什么）；events 是这一家自己的八种。 */
export type Company = { key: string; org: string; name: string; current: boolean; expired: boolean; until: number; watch: boolean; quiet: boolean; state: 'off' | 'opening' | 'on' | 'stopped'; why: Text; act: '' | 'login' | 'retry'; events: EventRow[] }
/** 面板停在哪一屏。放在后台，因为 Orca 里换一下标签页，面板就会整个重来。 */
export type View = { at: 'list' } | { at: 'login' } | { at: 'connect'; botId: string }
export type State = {
  checking: boolean; checkedAt: number; overall: Overall; problems: Problem[]; canKeep: boolean
  rows: BotRow[]; scan: Scan | null; view: View; login: Login; issues: Issue[]
  /** 登录着的每一家。 */ companies: Company[]
  events: EventRow[]; /** 个人事件是哪一种模式，交给哪个 bot。 */ mode: Mode; modeBot: { id: string; name: string } | null; /** 最近一次选的 bot。 */ modeLast: string; /** 该监听却停着的原因。 */ halt: Halt | null; /** 个人事件存在哪，没存过就是空的。 */ personal: string
  /** 有凭据、但没交给任何 bot 的机器人（旧版可以只存凭据）。 */
  spare: { id: string; robotName: Text }[]
  /** 给 AI 的技能装了没有。 */ ai: AiView; tool: Tool
  options: Options; root: string; /** 插件是哪一版，没读到就是空的，界面上写「v?」。 */ version: string
  /** 现在用哪种语言；language 是设置里选的，auto 是跟随 Orca。 */ lang: Lang; language: Language
}
/** 插件放的 dws。mine 是现在下载的，old 是旧版放在官方位置的，没有就是空的；used 是现在用的就是它；ask 是面板上还要不要提一句旧的那份。 */
export type Tool = { mine: Dws | null; old: Dws | null; ask: boolean }
export type Dws = { place: string; used: boolean }
/** message 是说给人听的一句，空的就是不用说。 */
export type Done = { ok: boolean; message: Text }
/** 浏览器没打开时，url 给面板，改用 Orca 自带的办法打开。 */
export type Opened = Done & { url?: string }
/** 网页上每一项数值设置怎么画。 */
export type FieldView = { key: string; label: Text; note: Text; unit: Text; def: number; min: number; max: number }
/** 两边都能用的操作。 */
export type Actions = {
  'check.run': { output: Done }
  'connection.remove': { input: { id: string }; output: Done }
  /** 退出一家，别家不动。没写 key 就是默认的那一家。 */
  'login.out': { input: { key?: string }; output: Done }
  /** 换默认账号：没写明哪家公司时，bot 的 dws 用的那一家。 */
  'login.prefer': { input: { key: string }; output: Done }
  /** 一家的提醒开不开；retry 是没开成的再试一次。 */
  'company.watch': { input: { key: string; on: boolean }; output: Done }
  'company.retry': { input: { key: string }; output: Done }
  /** 装、移除给 AI 的技能。面板上关掉那行提示也算选了不装。 */
  'ai.set': { input: { install: boolean }; output: Done }
  /** 删掉插件放的 dws。 */
  'tool.remove': { input: { which: string }; output: Done }
  /** 旧版放的那份不删，面板上不再提。 */
  'tool.keep': { output: Done }
  /** 换界面语言：auto 跟随 Orca，zh 中文，en 英文。点了立即生效。 */
  'lang.set': { input: { language: string }; output: Done }
  /** 换模式。副驾驶和全自动要给 bot；已经开着时也用来换 bot。换成全自动要 agreed。 */
  'event.mode': { input: { mode: string; botId?: string; agreed?: boolean }; output: Done }
}
/** 只有面板用。 */
export type PanelActions = {
  'state.get': { output: State }
  /** 面板还开着。开着的时候，看 bot 有没有变化要勤一点。locale 是 Orca 的界面语言，后台记着，状态栏和本机网页都照它。 */
  'panel.here': { input: { locale?: string }; output: null }
  'connect.scan': { input: { botId: string }; output: Done }
  /** 取消，或者看完结果收起来。 */
  'connect.cancel': { output: Done }
  'view.set': { input: View; output: null }
  'web.open': { input: { tab?: string; bot?: string }; output: Opened }
  'scan.open': { output: Opened }
  /** 开始登录，也用来换一个码、重试、再加一家。已经登录着的不会退出。 */
  'login.start': { input: { web?: boolean; /** 看过要下载什么，点了「下载」。 */ agreed?: boolean }; output: Done }
  /** 不登了，或者看完结果收起来。 */
  'login.close': { output: null }
  'login.open': { output: Opened }
}
/** 只有网页用。 */
export type WebActions = {
  'connect.manual': { input: { botId: string; clientId: string; clientSecret: string }; output: Done }
  'connect.spare': { input: { botId: string; id: string }; output: Done }
  'connection.save': { input: { id: string; files: string }; output: Done }
  'person.add': { input: { id: string; key: string }; output: Done }
  'person.remove': { input: { id: string; key: string }; output: Done }
  /** 去读钉钉里谁能搜到机器人。不写 id 就是全部；不等结果，读好了界面自己变。 */
  'reach.read': { input: { id?: string }; output: Done }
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
