// 和 bot 来回传话的「收发台」：Orca 里一个标题叫「钉钉」的终端，开在这个 bot 自己的标签栏里。
// 为什么要有它：交信要有发信人，bot 的回答要有地方收。实测只有「真的终端」这种身份，既显示成「钉钉」，又收得到回答，重开 Orca 后还在。
import type { Log } from '../log'
import { forLog, inZh, list, t, told, zhOnly, type Text } from '../text'
import { ask, type Asked } from './cli'
/** 标签页的标题跟着界面语言走；关的时候两种都认：它可能是换语言以前开的，也可能是旧版开的。 */
const TITLES = [zhOnly('钉钉'), 'DingTalk']
export type Answer = { id: string; requestId: string; body: string; chat: string }
export type Handed = { requestId: string; chat: string }
type Rec = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v : ''), chatOf = (v: unknown): string => { const s = str(v).replace(/^orca_session_id:/, ''); return s === 'new' || s.startsWith('bot:') ? '' : s }
const GONE = /^(terminal_handle_stale|terminal_not_found|terminal_gone)$/
export type Desk = ReturnType<typeof createDesk>
/** cli、bot 每次用时再问，因为设置和 bot 的名字会变。 */
export function createDesk(o: { log: Log; cli: () => string; bot: () => { id: string; name: string } }) {
  const { log } = o, base = (timeoutMs: number) => ({ custom: o.cli(), log, timeoutMs })
  return {
    /** 终端还在不在。null 是没问成，不能当作不在。 */
    async alive(handle: string): Promise<boolean | null> {
      const r = await ask(['terminal', 'show', '--terminal', handle], forLog('看收发台'), { ...base(15000), quiet: true }, ({ terminal }) => { const t = (terminal ?? {}) as Rec; return t.live !== false && t.connected !== false })
      return r.ok ? r.value : GONE.test(r.code) ? false : null
    },
    open: (): Promise<Asked<string>> => ask(['terminal', 'create', '--worktree', `name:${o.bot().name}`, '--title', t('name'), '--command', t('desk.hint')], forLog('开收发台'), base(30000), ({ terminal }) => { const h = str((terminal as Rec | undefined)?.handle); if (!h) throw told('desk.noHandle'); return h }),
    /** 只关标题对得上的，免得误关别人的。 */
    async close(handle: string): Promise<void> {
      const r = await ask(['terminal', 'show', '--terminal', handle], forLog('看收发台'), base(15000), ({ terminal }) => str((terminal as Rec | undefined)?.title))
      if (!r.ok) return
      if (!TITLES.includes(r.value)) { log.say(`没有关收发台：标题变成了「${r.value.slice(0, 20)}」，可能已经不是它`); return }
      await ask(['terminal', 'close', '--terminal', handle, '--tab'], forLog('关收发台'), base(15000), () => true)
    },
    /** 交给 bot。chat 空的就开新聊天。失败时看 none：能确定没交到，才可以再交。 */
    send: (handle: string, chat: string, subject: string, body: string): Promise<Asked<Handed>> => ask(['orchestration', 'send', '--to', `bot:${o.bot().id}`, '--from', handle, '--chat', chat || 'new', '--type', 'question', '--subject', subject, '--body-file', '-', '--full'], forLog('交给 bot '), { ...base(30000), input: body }, ({ message }) => {
      const x = (message ?? {}) as Rec, requestId = str(x.id); if (!requestId) throw told('desk.noMessageId', { fields: list(Object.keys(x)) })
      return { requestId, chat: chatOf(x.to_handle) }
    }),
    /** 取回收到的回答，旧的在前。 */
    answers: (handle: string): Promise<Asked<Answer[]>> => ask(['orchestration', 'inbox', '--terminal', handle, '--full', '--limit', '100'], forLog('取回答'), { ...base(20000), quiet: true }, ({ messages }) => {
      const out: Answer[] = []
      for (const m of ((Array.isArray(messages) ? messages : []) as Rec[]).reverse()) {
        if (m.type !== 'status' || !m.thread_id) continue
        let p: Rec; try { p = JSON.parse(str(m.payload)) as Rec } catch (e) { log.say(`一条来信附带的数据看不懂：${str(m.id)} ${(e as Error).name}`); continue }
        if (p?.botAnswer && p.requestId === m.thread_id) out.push({ id: str(m.id), requestId: str(m.thread_id), body: str(m.body), chat: chatOf(m.from_handle) })
      }
      return out
    })
  }
}
/** bot 被暂停了：Orca 直接退回，信没有交到。 */
export const isPaused = (r: { why: Text }): boolean => /\bis paused\b/.test(inZh(r.why))
/** 原来的聊天没了：换一个新聊天再交，是安全的。 */
export const chatGone = (r: { code: string; why: Text }): boolean => r.code === 'bot_chat_not_found' || /has ended: its chat was closed|has no chat/.test(inZh(r.why))
