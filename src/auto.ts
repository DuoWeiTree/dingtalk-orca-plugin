// 全自动：bot 写好要说的话，由插件用主人的名义发到钉钉。这里管五件事：对方的话里提到了什么（只提醒）、要发的话里替主人答应了什么（拦）、怎么认出要发的那几段、怎样不重复发、一小时最多发几次。
// 停下就不再发。发之前先记下来，记的编号每次都一样：没得到回应时再发一次，钉钉那边也只会有一条。
import { createHash, randomBytes } from 'node:crypto'
import type { Options } from './fields'
import type { Trouble } from './issues'
import { explain, span, type Log, shownError } from './log'
import type { Inbox } from './store/inbox'
import { forLog, m, zhOnly, type Text } from './text'
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** 这么久还没发出去、没回话的，就不发了：晚了反而添乱。 */
export const STALE = 30 * MINUTE
const AGAIN = [10000, MINUTE], LONGEST = 3000
/** 对方的话里提到的四样事。只用来在信里提醒 bot 一句，不拦回复。代号不跟界面语言走；给人和 bot 看的叫法从文字表里取。 */
export type Risk = 'money' | 'contract' | 'people' | 'promise'
const RISK_NAME = { money: 'auto.risk.money', contract: 'auto.risk.contract', people: 'auto.risk.people', promise: 'auto.risk.promise' } as const
/** 这一样叫什么；没有就是空的。 */
export const riskName = (r: Risk | ''): Text => (r ? m(RISK_NAME[r]) : '')
/** 英文里说哪一天、什么时候。只和「能不能…」「…之前」连着才算，单说一个 tomorrow 不算。 */
const ON_DAY = String.raw`today|tonight|tomorrow|tmrw?|(?:this|next)\s+(?:week|month|morning|afternoon|evening|(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tues?|wed|thu(?:rs?)?|fri|eod|eow|cob|end\s+of\s+(?:the\s+)?(?:day|week|month)|noon|midnight`
const ON_DATE = String.raw`${ON_DAY}|\d{1,2}(?::\d\d)?\s*(?:am|pm)|\d{1,2}(?:st|nd|rd|th)|\d{1,2}[/.-]\d{1,2}`
/** 认的是对方的话，不是界面：中文、英文的说法一直都认，和界面用哪种语言没有关系。英文按整个词认，design 不算 sign，firewall 不算 fire。 */
const RISKS: [Risk, RegExp[]][] = [
  ['money', [/[¥￥$€£]\s*\d|\d\s*(元|块钱|万块|美元|美金|rmb|usd|cny|eur|gbp|dollars?|bucks?|yuan)|钱|付款|汇款|转账|打款|收款|报价|价格|降价|涨价|打折|折扣|发票|报销|借款|预算|货款|尾款|定金|押金|账单|费用/i,
    /\b(?:price[sd]?|pricing|quot(?:e[sd]?|ation|ations|ing)|pay(?!\s*(?:raise|rise)\b)(?:s|ing|ment|ments|able)?|paid|invoic(?:e[sd]?|ing)|refund(?:s|ed|ing)?|discount(?:s|ed)?|budget(?:s|ed|ing)?|transfer(?:s|red|ring)?|deposit(?:s|ed)?|fees?|costs?|money|cash|billing|billed|reimburs(?:e[sd]?|ement|ements|ing)|loans?|rmb|usd|cny)\b/i, /\bbills?\b/]], // bill 只认小写的：大写开头的多半是人名
  ['contract', [/合同|协议|签约|签字|签署|盖章|公章/, /\b(?:contracts?|agreements?|sign(?:s|ed|ing)?(?![\s-]+(?:in|up|out)\b)|signatures?|nda|(?<!\bin\s)terms)\b/i]], // sign in、sign up 是登录，in terms of 是「就…来说」，不算
  ['people', [/工资|薪|奖金|年终奖|绩效|社保|入职|离职|辞职|辞退|开除|裁员|录用|招聘|转正|调岗|升职|请假/,
    /\b(?:salar(?:y|ies)|wages?|payroll|pay\s*(?:raise|rise)|(?:a|my|your|his|her|their)\s+raise|bonus(?:es)?|hir(?:e[sd]?|ing)|recruit(?:s|ed|ing|ment|ers?)?|offers?|resign(?:s|ed|ing|ation)?|quit(?:s|ting)?|fir(?:e[sd]?|ing)|lay\s?offs?|laid\s+off|terminat(?:e[sd]?|ion|ing)|promot(?:e[sd]?|ions?|ing)|demot(?:e[sd]?|ion)|leave|vacation|pto|time\s+off|days?\s+off|performance\s+(?:review|rating|evaluation)s?|appraisals?|probation|onboarding)\b/i]],
  ['promise', [/什么时候(能|可以|才|给|交|发|好|弄|做|完|到)|多久(能|可以|才|给|好|到)|几[号点天](能|可以|前|给|交|发|好|到)|(今天|今晚|明天|明早|后天|[这本下]?周[一二三四五六日天末]|月底|\d+\s*[号日点])(之?前|能|可以|给|交|发)[^。！？\n]{0,8}[吗么不？?]/,
    new RegExp(String.raw`\bwhen\s+(?:(?:can|could|will|would|should|shall|may|might)\s+(?:you|we|i|it|this|that|they|he|she|the)|(?:are|do)\s+you|is\s+it)\b|\bby\s+when\b|\bhow\s+(?:long|soon)\b|\beta\b|\bdeadlines?\b|\bdue\s+(?:date|by|on)\b|\b(?:can|could|will|would|may|shall)\s+(?:you|we|i|it|this|that|they)\b[^.!?\n]{0,60}\b(?:${ON_DAY})\b|\b(?:by|before|no\s+later\s+than)\s+(?:the\s+)?(?:${ON_DATE})\b`, 'i')]]
]
/** 对方的话里提到了哪一样，空的就是没有。只提醒，不拦：提到不等于要替主人答应。 */
export const risk = (text: string): Risk | '' => RISKS.find(([, ask]) => ask.some((r) => r.test(text)))?.[0] ?? ''
/** 要发出去的话里，替主人答应了哪一样：付钱、报价或改价、签约或认可条款、人事决定。只有这四样由插件拦；答应时间不拦，由信里的规矩管。 */
export type Vow = 'pay' | 'quote' | 'sign' | 'staff'
const VOW_NAME = { pay: 'auto.vow.pay', quote: 'auto.vow.quote', sign: 'auto.vow.sign', staff: 'auto.vow.staff' } as const
export const vowName = (v: Vow): Text => m(VOW_NAME[v])
const CNY = zhOnly(String.raw`(?:[¥￥$€£]\s*\d[\d,.]*|\d[\d,.]*\s*(?:元|块|万|千|美元|美金|欧元|rmb|usd|cny|eur|gbp|dollars?|yuan|bucks?))`), I = String.raw`\b(?:i|we)(?:['’]ll|['’]m\s+going\s+to|\s+will|\s+can|\s+shall|\s+am\s+going\s+to|\s+are\s+going\s+to)\b`
/** 认的是「答应」，不是「提到」：单说价格、发票、合同、请假这些词不算。一句一句看；这一句里说了「确认后回复」「不能」「要等」「吗」的，是在推给主人或者在问，不算答应。 */
const VOWS: [Vow, RegExp[]][] = [
  ['pay', [/(会|就|马上|立刻|这就|今天|明天|后天|稍后|回头|尽快|安排|可以|同意|答应|保证|一定)[^，,。]{0,6}(付款|付钱|付清|付给|付你|付您|打款|打钱|转账|汇款|汇给|支付(?!宝)|结清|结款|垫付|报销给|退款给|退给你|退给您|赔给|赔付)(?!流程|方式|进度|记录|凭证|信息|单|条件|通知|申请|审批|的事|问题|情况|时间|日期)/,
    /(钱|款|费用|货款|尾款|定金|押金|运费)[^，,。]{0,6}(我们?|公司|这边)(来|会|负责)?(出|付|承担|结|垫|报销)/, /(同意|批准|答应)[^，,。]{0,8}(付款|打款|转账|汇款|支付|报销|退款|赔偿)/,
    new RegExp(String.raw`${I}[^.!?\n]{0,40}\b(?:pay(?!\s+(?:attention|heed|a\s+visit|respects?))|(?:transfer|wire|send)\s+(?:you\s+)?(?:the\s+)?(?:money|funds|payment|amount|deposit|balance)|remit|reimburse|refund|cover\s+(?:it|that|this|the\s+(?:cost|fee|bill|expense)s?))\b`, 'i'), /\b(?:payment|money|refund|reimbursement|funds?)\b[^.!?\n]{0,30}\bwill\s+be\s+(?:sent|made|wired|transferred|processed|issued|paid)\b/i,
    /\b(?:i|we)\s+(?:approve|authori[sz]e|agree\s+to)\b[^.!?\n]{0,30}\b(?:payment|refund|reimbursement|transfer|expense|invoice)\b/i, /\bconsider\s+it\s+paid\b|\bit['’]?s\s+on\s+(?:us|me)\b/i]],
  ['quote', [new RegExp(zhOnly(String.raw`(报价|单价|价格|售价|优惠价|折后价|成交价|一口价|总价|收费|服务费)[^，,。]{0,12}${CNY}`), 'i'), /(给你们?|给您|算你|算您|收你|收您)[^，,。]{0,6}\d[\d,.]*\s*(元|块钱|万元|折|美元|美金)/, /(可以|能|同意|答应|给你们?|给您)[^，,。]{0,6}(降价|便宜|优惠|打折|让利|降到|免掉?(运费|费用|手续费))/, /按(这个|你说的|您说的|上次的)(价|报价)/, /打\s*[\d一二三四五六七八九]\s*(\.\d)?\s*折/,
    new RegExp(String.raw`\b(?:price|quote|quotation|rate|fee|charge)\b[^.!?\n]{0,30}\b(?:is|are|would\s+be|will\s+be|comes?\s+to|of)\b[^.!?\n]{0,12}${CNY}`, 'i'), new RegExp(String.raw`${CNY}\s*(?:per\s+(?:unit|piece|seat|head|set|kit|month|year|license|user)|each|a\s+(?:unit|piece|seat|head|set|kit)|\/\s*(?:unit|piece|seat|set|kit|pc))`, 'i'),
    new RegExp(String.raw`\b(?:i|we)\s+can\s+(?:do|offer|give\s+you|go\s+(?:down|as\s+low))\b[^.!?\n]{0,40}(?:\d+\s*%|discount|${CNY})`, 'i'), /\b\d+\s*%\s*(?:off|discount)\b/i, /\b(?:i|we)(?:['’]ll|\s+will|\s+can)\s+(?:match|lower|drop|reduce|waive)\b[^.!?\n]{0,30}\b(?:price|fee|rate|cost|quote)\b/i, /\bthe\s+(?:price|rate|quote)\s+(?:is|stays|remains|will\s+be)\s+(?:the\s+same|unchanged)\b/i]],
  ['sign', [/(可以|同意|答应|没问题|我来|我会|我们会|马上|这就|今天|明天|后天|尽快|回头|稍后)[^，,。]{0,8}((?<![标书便题])签(?![到收证])|盖章)/, /(同意|接受|认可)[^，,。]{0,10}(条款|合同|协议|条件)/, /(合同|协议|条款)[^，,。]{0,8}(没问题|可以签|就这样|就这么定|我们?同意|我们?接受|认可)/,
    new RegExp(String.raw`(?:${I}|\b(?:i|we)(?:['’]m|\s+am|\s+are)\s+happy\s+to)[^.!?\n]{0,40}\b(?:sign|countersign)\b(?![\s-]+(?:in|up|out|off|on)\b)`, 'i'), /\b(?:i|we)\s+(?:agree|accept|approve|consent)\b[^.!?\n]{0,30}\b(?:terms|contract|agreement|clauses?|conditions|nda)\b/i, /\b(?:terms|contract|agreement|clauses?|conditions)\b[^.!?\n]{0,20}\b(?:are|is|looks?|sounds?)\s+(?:fine|good|ok|okay|acceptable|great)\b/i, /\bconsider\s+it\s+signed\b|\b(?:you\s+have|it['’]?s)\s+a\s+deal\b/i]],
  ['staff', [/(同意|批准|批了|准了|准假)[^，,。]{0,8}(请假|休假|调休|年假|事假|病假)/, /(请假|休假|调休|年假|事假|病假)[^，,。]{0,6}(没问题|可以的|可以$|可以[，,。！!])/, /(请假|休假|调休|年假|事假|病假|假)[^，,。]{0,8}(批准了|同意了|准了|批了|通过了|我批|我同意|我准)/, /(录用|录取|聘用)(你|您|他|她|了|这位)/, /(发|给)[^，,。]{0,6}offer/i,
    /(同意|批准|答应|给你|给您|给他|给她)[^，,。]{0,8}(加薪|涨薪|涨工资|加工资|调薪|转正|升职|晋升|离职|辞职|调岗)/, /(辞退|开除|解雇|解聘|裁掉)(你|您|他|她|了)|(你|您|他|她)被(辞退|开除|解雇|解聘)/, /(工资|薪资|薪水|年薪|月薪|底薪|奖金|年终奖|提成)[^，,。]{0,10}(给到|定为|定在|涨到|调到|是|为|：|:)\s*\d/,
    /\b(?:your|the|his|her|their)\s+(?:leave|vacation|time\s+off|pto|days?\s+off|raise|bonus|promotion|resignation)\b[^.!?\n]{0,25}\b(?:is|are|has\s+been|have\s+been|was)\s+(?:approved|granted|confirmed|accepted)\b/i, /\b(?:i|we)(?:['’]ll|['’]ve|\s+will|\s+can|\s+have)?\s*(?:approved?|grant(?:ed)?)\b[^.!?\n]{0,30}\b(?:leave|vacation|time\s+off|pto|days?\s+off|raise|bonus|promotion)\b/i, /\b(?:leave|vacation|time\s+off|pto|days?\s+off)\b[^.!?\n]{0,12}\b(?:approved|granted)\b/i,
    /\byou(?:['’]re|\s+are)\s+(?:hired|fired|promoted|let\s+go|laid\s+off)\b/i, /\b(?:we|i)(?:['’]d|\s+would)\s+like\s+to\s+(?:offer\s+you|hire\s+you|extend\s+(?:you\s+)?an\s+offer)\b|\bthe\s+(?:job|position|role)\s+is\s+yours\b/i, /\b(?:go\s+ahead\s+and|feel\s+free\s+to|you\s+can|you\s+may)\s+take\s+(?:the|your|that|a|\d+)\b[^.!?\n]{0,15}\b(?:leave|days?|week|time)\b/i, /\b(?:salary|pay|bonus|raise)\b[^.!?\n]{0,20}\b(?:will\s+be|is\s+set\s+(?:at|to)|goes?\s+up\s+to)\b[^.!?\n]{0,10}\d/i]]
]
/** 这一句是在推给主人、在问、在说不行：不是答应。 */
const NOT_VOW = /不能|不可以|不行|没法|无法|还没|尚未|不会|确认后|确认一下|核实|再回复|再答复|问一下|请示|要等|得等|要先|是否|能不能|可不可以|会不会|吗|如果|要是|的话|需要[^，,。]{0,6}(批准|同意|确认|审批|签|定)|由[^，,。]{0,6}(本人|主人|他|她)[^，,。]{0,4}(定|批|确认|决定|审批)|[?？]|\b(?:can['’]?t|cannot|can\s+not|won['’]?t|unable|not\s+able|not\s+(?:mine|my\s+call)|(?:need|needs|have|has)\s+to\s+(?:check|confirm|ask|get)|once\s+(?:i|we|he|she|they)\b|after\s+(?:i|we)\s+(?:confirm|check)|(?:i|we)(?:['’]ll|\s+will)\s+(?:confirm|check|get\s+back|let\s+you\s+know|ask)|get\s+back\s+to\s+you|let\s+me\s+(?:check|confirm|ask)|not\s+sure|whether|if|pending|subject\s+to|needs?\s+(?:approval|sign-?off)|up\s+to\s+(?:him|her|them))\b/i
/** 要发的话里，哪一句在替主人答应，答应的是哪一样；没有就是空的。bot 那边信里交代过，这里再挡一道：不靠它每次都听话。 */
export function vow(text: string): { what: Vow; line: string } | null {
  for (const line of text.split(/(?<=[。！？!?；;\n])|(?<=\.)\s+/).map((s) => s.trim()).filter(Boolean)) { if (NOT_VOW.test(line)) continue; const hit = VOWS.find(([, rs]) => rs.some((r) => r.test(line))); if (hit) return { what: hit[0], line: [...line].slice(0, 120).join('') } }
  return null
}
export const newReplyTag = (): string => randomBytes(3).toString('hex')
export const replyMark = (tag: string): string => `[[DINGTALK-REPLY-${tag}]]`
/** 找同事的记号：冒号后面是他在通讯录里的 userId。信里写给 bot 看的那一个，后面是字面的「userId」。 */
export const askMark = (tag: string, user = 'userId'): string => `[[DINGTALK-ASK-${tag}:${user}]]`
/** userId 只许这些字：要原样放进命令里，开头不能是横线。 */
export const USER_ID = /^[A-Za-z0-9_$@.][\w$@.-]{0,63}$/
/** 一封信最多主动找几位同事；所有主动联系合起来，一小时最多几次。固定的，不在设置里。 */
export const REACH_EACH = 2, REACH_HOUR = 6
/** 回答里的一段：user 空的是回当前会话，不空是主动找这位同事。why 不空就是这一段不能发。 */
export type Part = { user: string; text: string; why: Text }
/** 从 bot 的回答里取出要发的几段：一行记号，下面是要说的话，到下一行记号为止。没有这一封的记号就是不用发：宁可少发，不把「好了」这种话发给别人。 */
export function readAnswer(body: string, tag: string): { parts: Part[]; why: Text } {
  const head = new RegExp(String.raw`\[\[DINGTALK-(?:REPLY-${tag}\]\]|ASK-${tag}:([^\]\s]*)\]\])`), parts: Part[] = []; let now: { user: string; lines: string[] } | null = null
  const close = (): void => { if (!now) return; const text = now.lines.join('\n').trim(), user = now.user; now = null
    const why: Text = /\[\[DINGTALK-/.test(text) ? m('auto.reply.hasMark') : [...text].length > LONGEST ? m('auto.reply.tooLong') : user && (user === 'userId' || !USER_ID.test(user)) ? m('auto.ask.badId') : ''
    if (text || why) parts.push({ user, text: why ? '' : text.replace(/!+\[/g, '['), why }) } // 「![」会让 dws 把这台电脑上的文件传出去；叹号要去干净，只去一个的话「!![」又成了「![」
  for (const l of body.split('\n')) { const x = head.exec(l); if (!x) { now?.lines.push(l); continue } close(); now = { user: x[0].includes('-ASK-') ? x[1] || 'userId' : '', lines: [l.slice(x.index + x[0].length)] } } close()
  return { parts, why: !parts.length && /\[\[DINGTALK-(?:REPLY|ASK)/.test(body) && !head.test(body) ? m('auto.reply.wrongMark') : '' }
}
/** 只看回当前会话的那一段。 */
export function readReply(body: string, tag: string): { text: string; why: Text } { const r = readAnswer(body, tag), p = r.parts.find((x) => !x.user); return { text: p?.text ?? '', why: p?.why || r.why } }
/** 发到哪：单聊按人，群按会话。user 不空是主动找同事：按通讯录里的 userId 发单聊，这时 conv 是已经知道的那个会话，还不知道就是空的。who 是给主人看的叫法：记的是「哪一句加参数」，说的时候才照语言写；旧版记下的是写好的字，原样用。 */
export type To = { conv: string; single: boolean; id: string; who: Text; user?: string }
/** sure：钉钉明说了不行；不然就是不知道发没发成。task 是钉钉给的发送编号，留着以后查。why 写进日志；told 是说给主人听的原因，没给就用 why 里钉钉说的那一段。 */
export type SendResult = { ok: true; task: string } | { ok: false; sure: boolean; why: string; told?: Text }
/** h 是主动找同事的那句话的指纹：它会作为「主人自己发的」送回来，靠它认出是哪个会话。 */
type Out = To & { key: string; text: string; at: number; tries: number; next: number; h?: string }
type Sent = { conv: string; key: string; at: number; task: string; user?: string; h?: string }
const print = (text: string): string => createHash('sha256').update(text.replace(/\s+/g, '')).digest('hex').slice(0, 16)
export type Replies = ReturnType<typeof createReplies>
export function createReplies(o: { log: Log; options: () => Options; send: (to: To, text: string, key: string) => Promise<SendResult>; /** 现在能不能发。 */ allowed: () => boolean; /** 要让主人知道的一句：交给 bot 转告，写进信的时候照当时的语言。 */ tell: (key: string, note: Text) => void; changed: () => void
  /** 主动找同事的那一条发出去了，问钉钉它在哪个会话；问不到就是空的。 */ locate?: (task: string) => Promise<string>; /** 知道了这位同事的单聊是哪个会话。 */ bound?: (user: string, conv: string) => void; /** 这一条最后没发出去：记着的前因不要了。 */ dropped?: (key: string) => void }) {
  const { log } = o; let box: Inbox | null = null, timer: NodeJS.Timeout | undefined, busy = false; const bad = new Map<string, { at: number; msg: Text }>(), full = new Map<string, { who: Text; until: number }>()
  const read = <T>(b: Inbox, k: string): T[] => { try { const x: unknown = JSON.parse(b.get(k) || '[]'); return Array.isArray(x) ? x as T[] : [] } catch (e) { log.say(`记着的「${k}」读不出来，从头记：${explain(e)}`); return [] } }
  const outs = (b: Inbox): Out[] => read<Out>(b, 'outbox'), put = (b: Inbox, l: Out[]): void => b.set('outbox', l.length ? JSON.stringify(l) : ''), sent = (b: Inbox): Sent[] => read<Sent>(b, 'sent').filter((s) => Date.now() - s.at < DAY), keep = (b: Inbox, l: Sent[]): void => b.set('sent', l.length ? JSON.stringify(l) : '')
  const hour = (b: Inbox): (Sent | Out)[] => [...sent(b), ...outs(b)].filter((s) => Date.now() - s.at < HOUR), recent = (b: Inbox, conv: string): number[] => hour(b).filter((s) => s.conv === conv).map((s) => s.at)
  const arm = (ms: number): void => { clearTimeout(timer); if (box) { timer = setTimeout(() => void flush(), Math.max(10, ms)); timer.unref?.() } }
  /** 这位同事的单聊是这个会话：发过的、排着的都记上，「一小时几次」和「主人自己说过没有」才算得对。 */
  function bind(b: Inbox, user: string, conv: string, why: string): void {
    const l = sent(b), q = outs(b); if (![...l, ...q].some((s) => s.user === user && s.conv !== conv)) return
    keep(b, l.map((s) => (s.user === user ? { ...s, conv } : s))); put(b, q.map((s) => (s.user === user ? { ...s, conv } : s))); log.say(`主动联系的一位同事，单聊是哪个会话认出来了（${why}）`); o.bound?.(user, conv)
  }
  async function flush(): Promise<void> {
    const b = box; if (busy || !b) return; const l = outs(b); if (!l.length) return; if (!o.allowed()) return arm(MINUTE / 2)
    const now = Date.now(), x = l.find((y) => y.next <= now); if (!x) return arm(Math.min(...l.map((y) => y.next)) - now)
    const away = (): void => put(b, outs(b).filter((y) => y.key !== x.key)), what = forLog(x.user ? '主动联系同事的一条' : '一条回复'); if (now - x.at > STALE) { away(); o.dropped?.(x.key); log.say(`${what}放了 ${span(now - x.at)}没发出去，不发了`); o.tell(x.key, m(x.user ? 'auto.stale.reach' : 'auto.stale', { who: x.who })); return arm(10) }
    busy = true; const t0 = Date.now(); let r: SendResult; try { r = await o.send(x, x.text, x.key) } catch (e) { r = { ok: false, sure: false, why: explain(e), told: shownError(e, (s) => log.mask(s).slice(0, 80)) } } finally { busy = false }
    try {
      if (r.ok) {
        const conv = outs(b).find((y) => y.key === x.key)?.conv ?? x.conv; away(); /* 先取会话再去掉：那一条可能比发送的结果先送回来，会话是刚才记在排着的这一条上的 */ keep(b, [...sent(b), { conv, key: x.key, at: Date.now(), task: r.task, ...(x.user && { user: x.user, h: x.h }) }].slice(-300))
        log.say(x.user ? `用主人的名义主动联系了一位同事：单聊，userId ${log.mask(x.user).slice(0, 3)}***，编号 ${x.key}，${Date.now() - t0}ms，第 ${x.tries + 1} 次${x.tries ? '才成' : ''}` : `用主人的名义回了一条：${x.single ? '单聊' : '群里'}，编号 ${x.key}，${Date.now() - t0}ms，第 ${x.tries + 1} 次${x.tries ? '才成' : ''}`)
        if (x.user && !conv && r.task && o.locate) { const user = x.user, task = r.task; void o.locate(task).then((c) => { if (c && box === b) bind(b, user, c, forLog('问钉钉问到的')) }).catch((e: unknown) => log.say(`问那一条发到了哪个会话，没问成，等它送回来时再认：${explain(e)}`)) }
      }
      else if (box === b) { // 停下以后才知道没成的，停的时候已经说过了
        const wait = AGAIN[x.tries]; log.say(`${what}没发成，第 ${x.tries + 1} 次，编号 ${x.key}，${Date.now() - t0}ms，${r.sure || !wait ? '不再试' : `${span(wait)}后用同一个编号再发`}：${r.why}`)
        if (r.sure || !wait) { away(); o.dropped?.(x.key); const msg = m(x.user ? (r.sure ? 'auto.unsent.sure.reach' : 'auto.unsent.unsure.reach') : r.sure ? 'auto.unsent.sure' : 'auto.unsent.unsure', { who: x.who, why: r.told ?? log.mask(r.why.split(zhOnly('，它说：')).at(-1)!).slice(0, 80) }); bad.set(x.key, { at: Date.now(), msg }); o.tell(x.key, msg); o.changed() } else put(b, outs(b).map((y) => (y.key === x.key ? { ...y, tries: y.tries + 1, next: Date.now() + wait } : y)))
      }
    } catch (e) { log.say(`${what}发完了，但没记下来：${explain(e)}`) }
    arm(10)
  }
  return {
    start(b: Inbox): void { box = b; arm(10) },
    /** 停下。返回还没发出去的是给谁的；clear 就是这些都不发了。 */
    stop(clear: boolean): Text[] { const b = box; box = null; clearTimeout(timer); full.clear(); if (!b || !clear) return []; const l = outs(b); put(b, []); for (const x of l) o.dropped?.(x.key); if (l.length) log.say(`停了，还没发的 ${l.length} 条不发了`); return l.map((x) => x.who) },
    /** 排上一条。key 是这一条自己的编号，同一个编号只会发一次；已经有了就返回 false。 */
    push(to: To, text: string, key: string): boolean { const b = box!; if (outs(b).some((x) => x.key === key) || sent(b).some((x) => x.key === key)) { log.say(`编号 ${key} 的已经有了，不再发`); return false } put(b, [...outs(b), { ...to, key, text, at: Date.now(), tries: 0, next: 0, ...(to.user && { h: print(text) }) }]); arm(10); return true },
    /** 这个编号发过、或者排着没有。 */
    has: (key: string): boolean => outs(box!).some((x) => x.key === key) || sent(box!).some((x) => x.key === key),
    /** 这个会话一小时里已经回满了没有。满了返回到几点为止。 */
    full(conv: string, who: Text): boolean { const b = box!, l = recent(b, conv); if (l.length < o.options().autoLimit) { full.delete(conv); return false } full.set(conv, { who, until: Math.min(...l) + HOUR }); return true },
    /** 主动联系：这位同事一小时里满了没有（和回他的算在一起）；所有主动联系合起来满了没有。 */
    reachFull(user: string, conv: string): 'one' | 'all' | '' { const l = hour(box!); return l.filter((s) => s.user).length >= REACH_HOUR ? 'all' : l.filter((s) => s.user === user || (!!conv && s.conv === conv)).length >= o.options().autoLimit ? 'one' : '' },
    /** 这一小时还能主动联系几次。 */
    reachLeft: (): number => Math.max(0, REACH_HOUR - hour(box!).filter((s) => s.user).length),
    /** 主人自己发的一条单聊送回来了：是不是插件刚才主动发的那一条。是的话就知道那位同事的单聊是哪个会话。 */
    echo(conv: string, text: string): void { const b = box; if (!b || !conv) return; const h = print(text), x = [...sent(b), ...outs(b)].find((s) => s.user && !s.conv && s.h === h && Date.now() - s.at < STALE); if (x?.user) bind(b, x.user, conv, forLog('照送回来的那一条认的')) },
    /** 来信的这位就是主动找过的那位同事：这个会话是他的单聊。 */
    met(user: string, conv: string): void { const b = box; if (b && user && conv) bind(b, user, conv, forLog('照来信人的编号认的')) },
    /** 这个时候以后，插件往这个会话发了几条。 */
    count: (conv: string, since: number): number => sent(box!).filter((s) => s.conv === conv && s.at >= since).length,
    troubles(): Trouble[] {
      const now = Date.now(), one = (key: string, badge: Text, msg: Text): Trouble => ({ key: `auto.${key}`, source: m('mode.auto'), level: 'warning', badge, msg, act: '', botId: '', id: '' })
      return [...[...full].filter(([, f]) => f.until > now).map(([c, f]) => one(`full.${c}`, m('auto.full.badge'), m('auto.full.msg', { who: f.who, n: o.options().autoLimit }))), ...[...bad].filter(([, x]) => now - x.at < HOUR).map(([k, x]) => one(k, m('auto.unsent.badge'), x.msg))]
    }
  }
}
