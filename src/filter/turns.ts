// 「对方说完没有」由 bot 判断：规则只合并连着秒发的；bot 觉得没说完就回一个记号，等下文；等不到就提醒它按现有的话回。纯逻辑。
import { createFilter, keyOf, type Batch, type FilterOptions, type FilterState, type Item } from './filter'
export const WAIT_MARK = '[[DINGTALK-WAIT]]' // bot 觉得对方没说完时只回这个；正常回答里不会出现
export const RULE = `先看对方说完没有。明显还没说完（例如只说「帮我算一下」，没说算什么；只发来一个文件，没说要做什么），就只回 ${WAIT_MARK} 这一个记号，别的都不写：它不会发到钉钉，对方的下一条会接着发到这个聊天。只要看得懂要做什么，就直接回答，不要为小细节等。`
export const NO_MORE = '【对方没有再说】等了一会儿，对方没有发新消息。请根据前面的话正常回复；还缺信息就问清楚缺什么。这次不要再回等待记号。'
export const FALLBACK = '您要我做什么？请再说具体一点。'
/** follow：接着上次没说完的；open：到现在还没正式回答的几条。 */
export type Ask = Batch & { seq: number; type: 'said' | 'nomore'; follow: boolean; open: string[] }
export type TurnsState = { filter: FilterState; seq: number; latest: [string, number][]; holds: [string, { ask: Ask; due: number }][] }
export type Verdict = { send: string } | { send: null; why: string; holding: boolean }

export function createTurns(o: Partial<FilterOptions> & { holdMs: number }, log: (s: string) => void, onDrop: (m: Item, why: string) => void) {
  const f = createFilter(o, onDrop), latest = new Map<string, number>(), holds = new Map<string, { ask: Ask; due: number }>(); let seq = 0
  const said = (outs: Batch[]): Ask[] => outs.map((b) => {
    const k = keyOf(b), h = holds.get(k), ask: Ask = { ...b, seq: ++seq, type: 'said', follow: !!h, open: [...(h?.ask.open ?? []), ...b.ids] }
    holds.delete(k); latest.set(k, ask.seq); return ask
  })
  return {
    tune(x: Partial<Pick<FilterOptions, 'quietMs' | 'names'>> & { holdMs?: number }): void { f.tune(x); if (x.holdMs) o.holdMs = x.holdMs },
    seen: f.seen,
    push(m: Item, now: number): Ask[] { const outs = said(f.push(m, now)), h = holds.get(keyOf(m)); if (h) h.due = now + o.holdMs; return outs }, // 他又说话了，哪怕只是「好的」，重新计时
    tick(now: number): Ask[] {
      const outs = said(f.tick(now))
      for (const [k, h] of [...holds]) {
        if (now < h.due || f.busy(k)) continue // 手上有正事，马上会交，不用提醒
        holds.delete(k); const ask: Ask = { ...h.ask, seq: ++seq, type: 'nomore', text: '', reason: '对方没有再说' }; latest.set(k, ask.seq); outs.push(ask)
      }
      return outs
    },
    /** 这件事交出去以后，同一个人又说了别的正事。 */
    newer(ask: Ask): boolean { const k = keyOf(ask); return latest.get(k) !== ask.seq || f.busy(k) },
    /** bot 答了：给出要发到钉钉的字，或者为什么不发。 */
    answer(ask: Ask, body: string, now: number): Verdict {
      const text = body.trim(), bare = text.replace(/^[`*\s「【"']+|[`*\s」】"'。.]+$/g, ''), k = keyOf(ask)
      if (!text.includes(WAIT_MARK)) return { send: text || '（bot 没有写内容）' }
      if (bare !== WAIT_MARK && bare !== WAIT_MARK.slice(0, -2)) { const rest = text.replaceAll(WAIT_MARK, '').trim(); log('答案里夹着等待记号，去掉后照发'); return { send: rest || FALLBACK } }
      if (ask.type === 'nomore') { log('已经说了对方没再说话，bot 还是回等待记号，改发固定的一句'); return { send: FALLBACK } }
      if (latest.get(k) !== ask.seq) return { send: null, why: '对方的下一句已经交过去了', holding: false }
      holds.set(k, { ask, due: now + o.holdMs }); return { send: null, why: 'bot 觉得对方还没说完，在等下文', holding: true }
    },
    nextAt(): number | null { const t = [f.nextAt(), ...[...holds.values()].map((h) => h.due)].filter((x): x is number => x !== null); return t.length ? Math.min(...t) : null },
    /** 还用得到的消息编号，清理旧资料时别删它们。 */
    ids: (): string[] => [...f.ids(), ...[...holds.values()].flatMap((h) => h.ask.open)],
    save: (): TurnsState => ({ filter: f.save(), seq, latest: [...latest].slice(-500), holds: [...holds] }),
    load(s: Partial<TurnsState>): void { f.load(s.filter ?? {}); seq = s.seq ?? 0; for (const [k, v] of s.latest ?? []) latest.set(k, v); for (const [k, v] of s.holds ?? []) holds.set(k, v) }
  }
}
