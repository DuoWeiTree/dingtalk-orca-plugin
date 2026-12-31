// 全自动：bot 写好要回的话，由插件用主人的名义发到钉钉。这里管四件事：哪些不能直接回、怎么认出要发的那一段、怎样不重复发、一小时最多回几次。
// 停下就不再发。发之前先记下来，记的编号每次都一样：没得到回应时再发一次，钉钉那边也只会有一条。
import { randomBytes } from 'node:crypto'
import type { Options } from './fields'
import type { Trouble } from './issues'
import { explain, span, type Log, shownError } from './log'
import type { Inbox } from './store/inbox'
import { m, zhOnly, type Text } from './text'
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** 这么久还没发出去、没回话的，就不发了：晚了反而添乱。 */
export const STALE = 30 * MINUTE
const AGAIN = [10000, MINUTE], LONGEST = 3000
/** 要问主人的四样事。代号不跟界面语言走；给人和 bot 看的叫法从文字表里取。 */
export type Risk = 'money' | 'contract' | 'people' | 'promise'
const RISK_NAME = { money: 'auto.risk.money', contract: 'auto.risk.contract', people: 'auto.risk.people', promise: 'auto.risk.promise' } as const
/** 这一样叫什么；没有就是空的。 */
export const riskName = (r: Risk | ''): Text => (r ? m(RISK_NAME[r]) : '')
/** 英文里说哪一天、什么时候。只和「能不能…」「我会…」「…之前」连着才算，单说一个 tomorrow 不算。 */
const ON_DAY = String.raw`today|tonight|tomorrow|tmrw?|(?:this|next)\s+(?:week|month|morning|afternoon|evening|(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|mon|tues?|wed|thu(?:rs?)?|fri|eod|eow|cob|end\s+of\s+(?:the\s+)?(?:day|week|month)|noon|midnight`
const ON_DATE = String.raw`${ON_DAY}|\d{1,2}(?::\d\d)?\s*(?:am|pm)|\d{1,2}(?:st|nd|rd|th)|\d{1,2}[/.-]\d{1,2}`, SPAN = String.raw`\d+\s*(?:min(?:ute)?s?|h(?:ou)?rs?|(?:business\s+|working\s+)?days?|weeks?|months?)`
/** 认的是对方的话和 bot 要回的话，不是界面：中文、英文的说法一直都认，和界面用哪种语言没有关系。宁可多拦。英文按整个词认，design 不算 sign，firewall 不算 fire。 */
const RISKS: [Risk, RegExp[], RegExp[]][] = [
  ['money', ...both(/[¥￥$€£]\s*\d|\d\s*(元|块钱|万块|美元|美金|rmb|usd|cny|eur|gbp|dollars?|bucks?|yuan)|钱|付款|汇款|转账|打款|收款|报价|价格|降价|涨价|打折|折扣|发票|报销|借款|预算|货款|尾款|定金|押金|账单|费用/i,
    /\b(?:price[sd]?|pricing|quot(?:e[sd]?|ation|ations|ing)|pay(?!\s*(?:raise|rise)\b)(?:s|ing|ment|ments|able)?|paid|invoic(?:e[sd]?|ing)|refund(?:s|ed|ing)?|discount(?:s|ed)?|budget(?:s|ed|ing)?|transfer(?:s|red|ring)?|deposit(?:s|ed)?|fees?|costs?|money|cash|billing|billed|reimburs(?:e[sd]?|ement|ements|ing)|loans?|rmb|usd|cny)\b/i, /\bbills?\b/)], // bill 只认小写的：大写开头的多半是人名
  ['contract', ...both(/合同|协议|签约|签字|签署|盖章|公章/, /\b(?:contracts?|agreements?|sign(?:s|ed|ing)?(?![\s-]+(?:in|up|out)\b)|signatures?|nda|(?<!\bin\s)terms)\b/i)], // sign in、sign up 是登录，in terms of 是「就…来说」，不算
  ['people', ...both(/工资|薪|奖金|年终奖|绩效|社保|入职|离职|辞职|辞退|开除|裁员|录用|招聘|转正|调岗|升职|请假/,
    /\b(?:salar(?:y|ies)|wages?|payroll|pay\s*(?:raise|rise)|(?:a|my|your|his|her|their)\s+raise|bonus(?:es)?|hir(?:e[sd]?|ing)|recruit(?:s|ed|ing|ment|ers?)?|offers?|resign(?:s|ed|ing|ation)?|quit(?:s|ting)?|fir(?:e[sd]?|ing)|lay\s?offs?|laid\s+off|terminat(?:e[sd]?|ion|ing)|promot(?:e[sd]?|ions?|ing)|demot(?:e[sd]?|ion)|leave|vacation|pto|time\s+off|days?\s+off|performance\s+(?:review|rating|evaluation)s?|appraisals?|probation|onboarding)\b/i)],
  // 问的和答的说法不一样：问「什么时候能给」，答「明天下班前发你」；英文问 when can you、by Friday，答 I'll … tomorrow、will be ready
  ['promise', [/什么时候(能|可以|才|给|交|发|好|弄|做|完|到)|多久(能|可以|才|给|好|到)|几[号点天](能|可以|前|给|交|发|好|到)|(今天|今晚|明天|明早|后天|[这本下]?周[一二三四五六日天末]|月底|\d+\s*[号日点])(之?前|能|可以|给|交|发)[^。！？\n]{0,8}[吗么不？?]/,
    new RegExp(String.raw`\bwhen\s+(?:(?:can|could|will|would|should|shall|may|might)\s+(?:you|we|i|it|this|that|they|he|she|the)|(?:are|do)\s+you|is\s+it)\b|\bby\s+when\b|\bhow\s+(?:long|soon)\b|\beta\b|\bdeadlines?\b|\bdue\s+(?:date|by|on)\b|\b(?:can|could|will|would|may|shall)\s+(?:you|we|i|it|this|that|they)\b[^.!?\n]{0,60}\b(?:${ON_DAY})\b|\b(?:by|before|no\s+later\s+than)\s+(?:the\s+)?(?:${ON_DATE})\b`, 'i')],
  [/(今天|今晚|明天|明早|后天|[这本下]周|周[一二三四五六日天末]|月底|月初|\d+\s*[号日点天]|\d+\s*个?(小时|分钟|工作日|星期|月))[^。！？\n]{0,12}(给[你您]|发[你您给]|交|完成|搞定|弄好|做好|做完|到货|发货|送到|寄出)|保证|承诺|答应[你您]|一定(会|能|给)/,
    new RegExp(String.raw`\b(?:i|we)(?:['’]ll|\s+will|\s+can|\s+shall)\b[^.!?\n]{0,60}\b(?:by|before|within|${ON_DAY}|in\s+${SPAN})\b|(?:\bwill|['’]ll)\s+be\s+(?:done|ready|delivered|finished|completed|sent|shipped|fixed|available|there)\b|\byou(?:['’]ll|\s+will)\s+(?:have|get|receive)\b|\b(?:promis(?:e[sd]?|ing)|guarantee[sd]?|commit(?:s|ted|ting)?\s+to|commitments?|assure[sd]?)\b|\bgive\s+(?:me|us)\s+(?:about\s+|another\s+|a\s+|an\s+)?(?:${SPAN}|sec(?:ond)?|minute|moment|hour|day|week)\b|\b(?:by|before|no\s+later\s+than)\s+(?:the\s+)?(?:${ON_DATE})\b|\b(?:within|in)\s+${SPAN}\b`, 'i')]]
]
function both(...r: RegExp[]): [RegExp[], RegExp[]] { return [r, r] }
/** 说到了哪一样要问主人的事，空的就是没有。out：看的是 bot 要回的话。bot 那边也交代过，这里再挡一道：不靠它每次都听话。 */
export const risk = (text: string, out = false): Risk | '' => RISKS.find(([, ask, say]) => (out ? say : ask).some((r) => r.test(text)))?.[0] ?? ''
export const newReplyTag = (): string => randomBytes(3).toString('hex')
export const replyMark = (tag: string): string => `[[DINGTALK-REPLY-${tag}]]`
/** 从 bot 的回答里取出要发的那一段。没有这一封的记号就是不用回：宁可少发，不把「好了」这种话发给别人。 */
export function readReply(body: string, tag: string): { text: string; why: Text } {
  const lines = body.split('\n'), i = lines.findIndex((l) => l.includes(replyMark(tag))); if (i < 0) return { text: '', why: /\[\[DINGTALK-REPLY/.test(body) ? m('auto.reply.wrongMark') : '' }
  const text = [lines[i]!.slice(lines[i]!.indexOf(replyMark(tag)) + replyMark(tag).length), ...lines.slice(i + 1)].join('\n').trim()
  if (/\[\[DINGTALK-/.test(text)) return { text: '', why: m('auto.reply.hasMark') }; if ([...text].length > LONGEST) return { text: '', why: m('auto.reply.tooLong') }
  return { text: text.replace(/!+\[/g, '['), why: '' } // 「![」会让 dws 把这台电脑上的文件传出去；叹号要去干净，只去一个的话「!![」又成了「![」
}
/** 发到哪：单聊按人，群按会话。who 是给主人看的叫法：记的是「哪一句加参数」，说的时候才照语言写；旧版记下的是写好的字，原样用。 */
export type To = { conv: string; single: boolean; id: string; who: Text }
/** sure：钉钉明说了不行；不然就是不知道发没发成。task 是钉钉给的发送编号，留着以后查。why 写进日志；told 是说给主人听的原因，没给就用 why 里钉钉说的那一段。 */
export type SendResult = { ok: true; task: string } | { ok: false; sure: boolean; why: string; told?: Text }
type Out = To & { key: string; text: string; at: number; tries: number; next: number }
type Sent = { conv: string; key: string; at: number; task: string }
export type Replies = ReturnType<typeof createReplies>
export function createReplies(o: { log: Log; options: () => Options; send: (to: To, text: string, key: string) => Promise<SendResult>; /** 现在能不能发。 */ allowed: () => boolean; /** 要让主人知道的一句：交给 bot 转告，写进信的时候照当时的语言。 */ tell: (key: string, note: Text) => void; changed: () => void }) {
  const { log } = o; let box: Inbox | null = null, timer: NodeJS.Timeout | undefined, busy = false; const bad = new Map<string, { at: number; msg: Text }>(), full = new Map<string, { who: Text; until: number }>()
  const read = <T>(b: Inbox, k: string): T[] => { try { const x: unknown = JSON.parse(b.get(k) || '[]'); return Array.isArray(x) ? x as T[] : [] } catch (e) { log.say(`记着的「${k}」读不出来，从头记：${explain(e)}`); return [] } }
  const outs = (b: Inbox): Out[] => read<Out>(b, 'outbox'), put = (b: Inbox, l: Out[]): void => b.set('outbox', l.length ? JSON.stringify(l) : ''), sent = (b: Inbox): Sent[] => read<Sent>(b, 'sent').filter((s) => Date.now() - s.at < DAY), keep = (b: Inbox, l: Sent[]): void => b.set('sent', l.length ? JSON.stringify(l) : '')
  const recent = (b: Inbox, conv: string): number[] => [...sent(b), ...outs(b)].filter((s) => s.conv === conv && Date.now() - s.at < HOUR).map((s) => s.at)
  const arm = (ms: number): void => { clearTimeout(timer); if (box) { timer = setTimeout(() => void flush(), Math.max(10, ms)); timer.unref?.() } }
  async function flush(): Promise<void> {
    const b = box; if (busy || !b) return; const l = outs(b); if (!l.length) return; if (!o.allowed()) return arm(MINUTE / 2)
    const now = Date.now(), x = l.find((y) => y.next <= now); if (!x) return arm(Math.min(...l.map((y) => y.next)) - now)
    const away = (): void => put(b, outs(b).filter((y) => y.key !== x.key)); if (now - x.at > STALE) { away(); log.say(`一条回复放了 ${span(now - x.at)}没发出去，不发了`); o.tell(x.key, m('auto.stale', { who: x.who })); return arm(10) }
    busy = true; const t0 = Date.now(); let r: SendResult; try { r = await o.send(x, x.text, x.key) } catch (e) { r = { ok: false, sure: false, why: explain(e), told: shownError(e, (s) => log.mask(s).slice(0, 80)) } } finally { busy = false }
    try {
      if (r.ok) { away(); keep(b, [...sent(b), { conv: x.conv, key: x.key, at: Date.now(), task: r.task }].slice(-300)); log.say(`用主人的名义回了一条：${x.single ? '单聊' : '群里'}，编号 ${x.key}，${Date.now() - t0}ms，第 ${x.tries + 1} 次${x.tries ? '才成' : ''}`) }
      else if (box === b) { // 停下以后才知道没成的，停的时候已经说过了
        const wait = AGAIN[x.tries]; log.say(`回复没发成，第 ${x.tries + 1} 次，编号 ${x.key}，${Date.now() - t0}ms，${r.sure || !wait ? '不再试' : `${span(wait)}后用同一个编号再发`}：${r.why}`)
        if (r.sure || !wait) { away(); const msg = m(r.sure ? 'auto.unsent.sure' : 'auto.unsent.unsure', { who: x.who, why: r.told ?? log.mask(r.why.split(zhOnly('，它说：')).at(-1)!).slice(0, 80) }); bad.set(x.key, { at: Date.now(), msg }); o.tell(x.key, msg); o.changed() } else put(b, outs(b).map((y) => (y.key === x.key ? { ...y, tries: y.tries + 1, next: Date.now() + wait } : y)))
      }
    } catch (e) { log.say(`回复发完了，但没记下来：${explain(e)}`) }
    arm(10)
  }
  return {
    start(b: Inbox): void { box = b; arm(10) },
    /** 停下。返回还没发出去的是给谁的；clear 就是这些都不发了。 */
    stop(clear: boolean): Text[] { const b = box; box = null; clearTimeout(timer); full.clear(); if (!b || !clear) return []; const l = outs(b); put(b, []); if (l.length) log.say(`停了，还没发的 ${l.length} 条回复不发了`); return l.map((x) => x.who) },
    /** 排上一条。key 是这一条自己的编号，同一个编号只会发一次。 */
    push(to: To, text: string, key: string): void { const b = box!; if (outs(b).some((x) => x.key === key) || sent(b).some((x) => x.key === key)) { log.say(`编号 ${key} 的回复已经有了，不再发`); return } put(b, [...outs(b), { ...to, key, text, at: Date.now(), tries: 0, next: 0 }]); arm(10) },
    /** 这个会话一小时里已经回满了没有。满了返回到几点为止。 */
    full(conv: string, who: Text): boolean { const b = box!, l = recent(b, conv); if (l.length < o.options().autoLimit) { full.delete(conv); return false } full.set(conv, { who, until: Math.min(...l) + HOUR }); return true },
    /** 这个时候以后，插件往这个会话发了几条。 */
    count: (conv: string, since: number): number => sent(box!).filter((s) => s.conv === conv && s.at >= since).length,
    troubles(): Trouble[] {
      const now = Date.now(), one = (key: string, badge: Text, msg: Text): Trouble => ({ key: `auto.${key}`, source: m('mode.auto'), level: 'warning', badge, msg, act: '', botId: '', id: '' })
      return [...[...full].filter(([, f]) => f.until > now).map(([c, f]) => one(`full.${c}`, m('auto.full.badge'), m('auto.full.msg', { who: f.who, n: o.options().autoLimit }))), ...[...bad].filter(([, x]) => now - x.at < HOUR).map(([k, x]) => one(k, m('auto.unsent.badge'), x.msg))]
    }
  }
}
