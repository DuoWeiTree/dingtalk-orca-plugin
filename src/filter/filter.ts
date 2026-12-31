// 把连着发的几句合成一件事，挡掉重复的、群里没 @ 的、只是客套的。纯逻辑：不联网、不读时钟、不起定时器，时间由外面给。
import type { Incoming } from '../dingtalk/message'
import { forLog, zhOnly } from '../text'
export type Item = Pick<Incoming, 'id' | 'conversationId' | 'isGroup' | 'mentionsMe' | 'text' | 'hasMedia'> & { senderKey: string; senderName: string; quoted: boolean }
export type FilterOptions = {
  /** 这么久没新消息，就算发完了；最后一句明显说完了，等短一点。 */
  quietMs: number; shortQuietMs: number
  /** 从第一条算起最多等这么久，一直在发也先交一批。 */
  maxWaitMs: number
  /** 只发了「在吗」，留这么久；期间说了正事就一起带上，没说就丢掉。 */
  greetingMs: number
  /** 群里 @ 过之后，同一个人这么久内的话都算补充。 */
  followMs: number
  /** 攒太多就先交。 */
  maxChars: number; maxMessages: number
  /** 机器人的名字；去掉正文里的 @名字 后再判断。 */
  names: string[]
}
// 招呼和客套话是照着认的词，不是给人看的：中文、英文一直都认，不跟界面语言走。
const GREETINGS = [...zhOnly('在|在吗|在不|在不在|在么|在嘛|有人吗|有人在吗|你好|您好|你好啊|哈喽|哈啰|嗨|早|早上好|上午好|中午好|下午好|晚上好|忙吗|在忙吗|方便吗|打扰了|打扰一下|请问|请问在吗').split('|'), 'hi', 'hello', 'hey', 'hi there', 'hello there', 'good morning', 'good afternoon', 'good evening', 'are you there', 'anyone there', 'excuse me']
const CHATTER = [...zhOnly('嗯|嗯嗯|哦|哦哦|噢|好|好的|好哒|好滴|好嘞|收到|知道了|明白|明白了|谢谢|谢谢你|谢啦|多谢|辛苦了|辛苦|哈哈|哈哈哈|呵呵|赞').split('|'), 'ok', 'okay', '666', '1', 'thanks', 'thank you', 'thx', 'got it', 'noted', 'haha', 'lol']
const strip = (s: string): string => s.toLowerCase().replace(/\[[^\[\]\s]{1,6}\]/g, '').replace(/[\s\p{P}\p{S}\p{Extended_Pictographic}\u200d\ufe0f]+/gu, '')
const FINISHED = /(?:[?？。!！]|谢谢|谢了|辛苦了?|多谢|就这些|就这样|没了|说完了|以上|吗|呢|怎么办|怎么弄|是什么|多少|\bthanks|\bthank you|\bthat's all|\bthat is all)$/i
const greet = new Set(GREETINGS.map(strip)), chat = new Set(CHATTER.map(strip)), greetLong = [...greet].filter((x) => x.length > 1).sort((a, b) => b.length - a.length)
/** 只是招呼以外的客套：「好的」「收到」、一个表情。 */
export const chatter = (t: string): boolean => { const s = strip(t); return !/\[(图片|文件|语音|视频|链接|卡片|名片|位置|聊天记录|Image|File|Voice|Video)/.test(t) && (!s || chat.has(s)) }
type Box = { conversationId: string; senderKey: string; senderName: string; isGroup: boolean; items: Item[]; first: number; last: number; workAt: number }
/** 交出去的一件事。text 是合起来的原话。reason 只写进日志。 */
export type Batch = { conversationId: string; isGroup: boolean; senderKey: string; senderName: string; text: string; ids: string[]; reason: string; waitedMs: number }
export type FilterState = { boxes: [string, Box][]; follow: [string, number][]; seen: [string, number][] }
export const keyOf = (o: { conversationId: string; senderKey: string }): string => JSON.stringify([o.conversationId, o.senderKey]) // 每个会话里的每个人各算各的

export function createFilter(options: Partial<FilterOptions> = {}, onDrop: (m: Item, why: string) => void = () => {}) {
  const o: FilterOptions = { quietMs: 4000, shortQuietMs: 2500, maxWaitMs: 45000, greetingMs: 120000, followMs: 60000, maxChars: 8000, maxMessages: 30, names: [], ...options }
  const fit = (): void => { o.shortQuietMs = Math.min(options.shortQuietMs ?? 2500, o.quietMs); o.maxWaitMs = Math.max(options.maxWaitMs ?? 45000, o.quietMs) }; fit()
  const boxes = new Map<string, Box>(), follow = new Map<string, number>(), seen = new Map<string, number>()
  const clean = (t: string): string => o.names.reduce((s, n) => s.replaceAll('@' + n, ''), t).trim()
  /** work 正事，greeting 打招呼，chatter 客套，empty 只有 @ 或表情 */
  function kind(m: Item): 'work' | 'greeting' | 'chatter' | 'empty' {
    if (m.hasMedia || m.quoted) return 'work' // 图片、文件、引用别人的话，一律算正事
    let s = strip(clean(m.text)); if (!s) return 'empty'
    if (greet.has(s)) return 'greeting'
    if (chat.has(s)) return 'chatter'
    for (let i = 0; i < 4 && s; i++) { const g = greetLong.find((x) => s.startsWith(x)); if (!g) break; s = s.slice(g.length) } // 「你好在吗」这种连着的招呼
    return s ? 'work' : 'greeting'
  }
  const dueOf = (b: Box): number => (b.workAt ? Math.min(b.last + (FINISHED.test(clean(b.items.at(-1)!.text)) ? o.shortQuietMs : o.quietMs), b.workAt + o.maxWaitMs) : b.last + o.greetingMs)
  function emit(key: string, b: Box, reason: string, now: number): Batch {
    boxes.delete(key); return { conversationId: b.conversationId, isGroup: b.isGroup, senderKey: b.senderKey, senderName: b.senderName, text: b.items.map((i) => clean(i.text)).filter(Boolean).join('\n'), ids: b.items.map((i) => i.id), reason, waitedMs: now - b.first }
  }
  function tick(now: number): Batch[] {
    const out: Batch[] = []
    for (const [key, b] of [...boxes].sort((x, y) => dueOf(x[1]) - dueOf(y[1]))) {
      if (now < dueOf(b)) continue
      if (!b.workAt) { boxes.delete(key); for (const i of b.items) onDrop(i, forLog('只打了招呼，没说事')); continue }
      out.push(emit(key, b, forLog(now >= b.workAt + o.maxWaitMs ? '等太久了' : '说完了'), now))
    }
    for (const [k, t] of follow) if (t < now) follow.delete(k)
    return out
  }
  function push(m: Item, now: number): Batch[] {
    if (seen.has(m.id)) { onDrop(m, forLog('重复')); return [] }
    seen.set(m.id, now); for (const [id, t] of seen) { if (now - t < 86400000 && seen.size <= 2000) break; seen.delete(id) }
    const key = keyOf(m), out = tick(now), drop = (why: string): Batch[] => { onDrop(m, why); return out }
    if (m.isGroup) { if (m.mentionsMe) follow.set(key, now + o.followMs); else if ((follow.get(key) ?? -Infinity) < now) return drop(forLog('群里没 @ 我')) }
    const k = kind(m), b = boxes.get(key)
    if (k === 'chatter' && !b?.workAt) return drop(forLog('只是客套话'))
    if (k === 'empty' && !b && !(m.isGroup && m.mentionsMe)) return drop(forLog('没有内容'))
    const box: Box = b ?? { conversationId: m.conversationId, senderKey: m.senderKey, senderName: m.senderName, isGroup: m.isGroup, items: [], first: now, last: now, workAt: 0 }
    if (k === 'work') box.workAt ||= now
    box.items.push(m); box.last = now; boxes.set(key, box)
    if (box.workAt && (box.items.length >= o.maxMessages || box.items.reduce((n, i) => n + i.text.length, 0) >= o.maxChars)) out.push(emit(key, box, forLog('攒太多了'), now))
    return out
  }
  return {
    /** 设置改了，不用重来，下一条就按新的算 */
    tune(x: Partial<Pick<FilterOptions, 'quietMs' | 'names'>>): void { Object.assign(o, x); fit() },
    push, tick, seen: (id: string) => seen.has(id),
    /** 这个人手上攒着正事没有 */
    busy: (key: string) => !!boxes.get(key)?.workAt,
    nextAt: (): number | null => (boxes.size ? Math.min(...[...boxes.values()].map(dueOf)) : null),
    ids: (): string[] => [...boxes.values()].flatMap((b) => b.items.map((i) => i.id)),
    /** 存盘和恢复：重启时，攒到一半的话不能丢 */
    save: (): FilterState => ({ boxes: [...boxes], follow: [...follow], seen: [...seen] }),
    load(s: Partial<FilterState>): void { for (const [k, v] of s.boxes ?? []) boxes.set(k, v); for (const [k, v] of s.follow ?? []) follow.set(k, v); for (const [k, v] of s.seen ?? []) seen.set(k, v) }
  }
}
