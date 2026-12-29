// 全自动：bot 写好要回的话，由插件用主人的名义发到钉钉。这里管四件事：哪些不能直接回、怎么认出要发的那一段、怎样不重复发、一小时最多回几次。
// 停下就不再发。发之前先记下来，记的编号每次都一样：没得到回应时再发一次，钉钉那边也只会有一条。
import { randomBytes } from 'node:crypto'
import type { Options } from './fields'
import type { Trouble } from './issues'
import { explain, span, type Log } from './log'
import type { Inbox } from './store/inbox'
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** 这么久还没发出去、没回话的，就不发了：晚了反而添乱。 */
export const STALE = 30 * MINUTE
const AGAIN = [10000, MINUTE], LONGEST = 3000
const RISKS: [string, RegExp, RegExp][] = [
  ['钱', ...both(/[¥￥$]\s*\d|\d\s*(元|块钱|万块|美元|美金|rmb|usd)|钱|付款|汇款|转账|打款|收款|报价|价格|降价|涨价|打折|折扣|发票|报销|借款|预算|货款|尾款|定金|押金|账单|费用/i)],
  ['合同', ...both(/合同|协议|签约|签字|签署|盖章|公章/)],
  ['人事', ...both(/工资|薪|奖金|年终奖|绩效|社保|入职|离职|辞职|辞退|开除|裁员|录用|招聘|offer|转正|调岗|升职|请假/i)],
  // 问的和答的说法不一样：问「什么时候能给」，答「明天下班前发你」
  ['承诺时间', /什么时候(能|可以|才|给|交|发|好|弄|做|完|到)|多久(能|可以|才|给|好|到)|几[号点天](能|可以|前|给|交|发|好|到)|(今天|今晚|明天|明早|后天|[这本下]?周[一二三四五六日天末]|月底|\d+\s*[号日点])(之?前|能|可以|给|交|发)[^。！？\n]{0,8}[吗么不？?]/,
    /(今天|今晚|明天|明早|后天|[这本下]周|周[一二三四五六日天末]|月底|月初|\d+\s*[号日点天]|\d+\s*个?(小时|分钟|工作日|星期|月))[^。！？\n]{0,12}(给[你您]|发[你您给]|交|完成|搞定|弄好|做好|做完|到货|发货|送到|寄出)|保证|承诺|答应[你您]|一定(会|能|给)/]
]
function both(r: RegExp): [RegExp, RegExp] { return [r, r] }
/** 说到了哪一样要问主人的事，空的就是没有。bot 那边也交代过，这里再挡一道：不靠它每次都听话。 */
export const risk = (text: string, out = false): string => RISKS.find(([, ask, say]) => (out ? say : ask).test(text))?.[0] ?? ''
export const newReplyTag = (): string => randomBytes(3).toString('hex')
export const replyMark = (tag: string): string => `[[DINGTALK-REPLY-${tag}]]`
/** 从 bot 的回答里取出要发的那一段。没有这一封的记号就是不用回：宁可少发，不把「好了」这种话发给别人。 */
export function readReply(body: string, tag: string): { text: string; why: string } {
  const lines = body.split('\n'), i = lines.findIndex((l) => l.includes(replyMark(tag))); if (i < 0) return { text: '', why: /\[\[DINGTALK-REPLY/.test(body) ? '记号对不上' : '' }
  const text = [lines[i]!.slice(lines[i]!.indexOf(replyMark(tag)) + replyMark(tag).length), ...lines.slice(i + 1)].join('\n').trim()
  if (/\[\[DINGTALK-/.test(text)) return { text: '', why: '里面还有插件用的记号' }; if ([...text].length > LONGEST) return { text: '', why: '太长了' }
  return { text: text.replace(/!+\[/g, '['), why: '' } // 「![」会让 dws 把这台电脑上的文件传出去；叹号要去干净，只去一个的话「!![」又成了「![」
}
/** 发到哪：单聊按人，群按会话。who 是给主人看的叫法。 */
export type To = { conv: string; single: boolean; id: string; who: string }
/** sure：钉钉明说了不行；不然就是不知道发没发成。task 用来查这一条的编号。 */
export type SendResult = { ok: true; task: string } | { ok: false; sure: boolean; why: string }
type Out = To & { key: string; text: string; at: number; tries: number; next: number }
export type Sent = { conv: string; key: string; at: number; task: string; id: string }
export type Replies = ReturnType<typeof createReplies>
export function createReplies(o: { log: Log; options: () => Options; send: (to: To, text: string, key: string) => Promise<SendResult>; /** 现在能不能发。 */ allowed: () => boolean; /** 要让主人知道的一句。 */ tell: (key: string, note: string) => void; changed: () => void }) {
  const { log } = o; let box: Inbox | null = null, timer: NodeJS.Timeout | undefined, busy = false; const bad = new Map<string, { at: number; msg: string }>(), full = new Map<string, { who: string; until: number }>()
  const read = <T>(b: Inbox, k: string): T[] => { try { const x: unknown = JSON.parse(b.get(k) || '[]'); return Array.isArray(x) ? x as T[] : [] } catch (e) { log.say(`记着的「${k}」读不出来，从头记：${explain(e)}`); return [] } }
  const outs = (b: Inbox): Out[] => read<Out>(b, 'outbox'), put = (b: Inbox, l: Out[]): void => b.set('outbox', l.length ? JSON.stringify(l) : ''), sent = (b: Inbox): Sent[] => read<Sent>(b, 'sent').filter((s) => Date.now() - s.at < DAY), keep = (b: Inbox, l: Sent[]): void => b.set('sent', l.length ? JSON.stringify(l) : '')
  const recent = (b: Inbox, conv: string): number[] => [...sent(b), ...outs(b)].filter((s) => s.conv === conv && Date.now() - s.at < HOUR).map((s) => s.at)
  const arm = (ms: number): void => { clearTimeout(timer); if (box) { timer = setTimeout(() => void flush(), Math.max(10, ms)); timer.unref?.() } }
  async function flush(): Promise<void> {
    const b = box; if (busy || !b) return; const l = outs(b); if (!l.length) return; if (!o.allowed()) return arm(MINUTE / 2)
    const now = Date.now(), x = l.find((y) => y.next <= now); if (!x) return arm(Math.min(...l.map((y) => y.next)) - now)
    const away = (): void => put(b, outs(b).filter((y) => y.key !== x.key)); if (now - x.at > STALE) { away(); log.say(`一条回复放了 ${span(now - x.at)}没发出去，不发了`); o.tell(x.key, `给${x.who}的回复没发出去，已经隔太久，不发了`); return arm(10) }
    busy = true; const t0 = Date.now(); let r: SendResult; try { r = await o.send(x, x.text, x.key) } catch (e) { r = { ok: false, sure: false, why: explain(e) } } finally { busy = false }
    try {
      if (r.ok) { away(); keep(b, [...sent(b), { conv: x.conv, key: x.key, at: Date.now(), task: r.task, id: '' }].slice(-300)); log.say(`用主人的名义回了一条：${x.single ? '单聊' : '群里'}，编号 ${x.key}，${Date.now() - t0}ms，第 ${x.tries + 1} 次${x.tries ? '才成' : ''}`) }
      else if (box === b) { // 停下以后才知道没成的，停的时候已经说过了
        const wait = AGAIN[x.tries]; log.say(`回复没发成，第 ${x.tries + 1} 次，编号 ${x.key}，${Date.now() - t0}ms，${r.sure || !wait ? '不再试' : `${span(wait)}后用同一个编号再发`}：${r.why}`)
        if (r.sure || !wait) { away(); const msg = `给${x.who}的回复${r.sure ? '没发出去' : '不知道发出去没有'}（${log.mask(r.why.split('，它说：').at(-1)!).slice(0, 80)}）`; bad.set(x.key, { at: Date.now(), msg }); o.tell(x.key, msg); o.changed() } else put(b, outs(b).map((y) => (y.key === x.key ? { ...y, tries: y.tries + 1, next: Date.now() + wait } : y)))
      }
    } catch (e) { log.say(`回复发完了，但没记下来：${explain(e)}`) }
    arm(10)
  }
  return {
    start(b: Inbox): void { box = b; arm(10) },
    /** 停下。返回还没发出去的是给谁的；clear 就是这些都不发了。 */
    stop(clear: boolean): string[] { const b = box; box = null; clearTimeout(timer); full.clear(); if (!b || !clear) return []; const l = outs(b); put(b, []); if (l.length) log.say(`停了，还没发的 ${l.length} 条回复不发了`); return l.map((x) => x.who) },
    /** 排上一条。key 是这一条自己的编号，同一个编号只会发一次。 */
    push(to: To, text: string, key: string): void { const b = box!; if (outs(b).some((x) => x.key === key) || sent(b).some((x) => x.key === key)) { log.say(`编号 ${key} 的回复已经有了，不再发`); return } put(b, [...outs(b), { ...to, key, text, at: Date.now(), tries: 0, next: 0 }]); arm(10) },
    /** 这个会话一小时里已经回满了没有。满了返回到几点为止。 */
    full(conv: string, who: string): boolean { const b = box!, l = recent(b, conv); if (l.length < o.options().autoLimit) { full.delete(conv); return false } full.set(conv, { who, until: Math.min(...l) + HOUR }); return true },
    /** 这个时候以后，插件往这个会话发了几条。 */
    count: (conv: string, since: number): number => sent(box!).filter((s) => s.conv === conv && s.at >= since).length,
    sent, keep,
    troubles(): Trouble[] {
      const now = Date.now(), t = (key: string, badge: string, msg: string): Trouble => ({ key: `auto.${key}`, source: '全自动', level: 'warning', badge, msg, act: '', botId: '', id: '' })
      return [...[...full].filter(([, f]) => f.until > now).map(([c, f]) => t(`full.${c}`, '只提醒', `${f.who}这一小时已经替你回了 ${o.options().autoLimit} 次，先只提醒你`)), ...[...bad].filter(([, x]) => now - x.at < HOUR).map(([k, x]) => t(k, '没发出去', x.msg))]
    }
  }
}
