// 来一封新邮件，钉钉自己的「邮箱助手」还会再发一条私聊说同一封信，可能还是从另一家来的。这里认它们是不是同一封：是就只留邮件那一条提醒。
// 私聊里没有邮件编号和地址，只能靠标题和时间。拿不准就不算，两条都提醒：重复一次只是多看一眼。
import { forLog, zhOnly } from './text'
const MINUTE = 60000
/** 钉钉给它起的名字，不是人名。同事改成这个名字也不要紧，还要有一封真的邮件对得上。照着认发的人，界面换成英文也是这两个字。 */
export const HELPER = zhOnly('邮箱助手')
/** 两条相差这么久以内才可能是同一封；标题不到这么多字的不拿来认。 */
export const NEAR = 2 * MINUTE; const SHORT = 4
/** 它的私聊最多等这么久。测试里会调短。 */
export const patience = (): number => Number(process.env.DINGTALK_ORCA_MAIL_WAIT) || MINUTE
/** at 是钉钉说的时间，came 是到本机的时间。 */
export type Chat = { id: string; at: number; came: number; text: string }
/** 一封由「邮件」那一条提醒的信，还排着的、已经交了的都算。titled：什么时候查到标题的，0 是还没有；chat：已经抵掉了哪一条私聊；tries：标题没查成过几次，null 是不用再查了。 */
export type Letter = { id: string; at: number; subject: string; titled: number; chat: string; tries: number | null }
/** 整行比，不用「里面含有」。加粗的两头带着星号，去掉再比一次。 */
const lines = (s: string): Set<string> => new Set(s.split(/\r?\n/).flatMap((l) => [l.trim(), l.trim().replace(/^\*+\s*|\s*\*+$/g, '')]))
/** 这条私聊和哪一封是同一封；没有就说清为什么，写进日志。 */
export function match<T extends Letter>(c: Chat, all: T[]): { hit: T | null; why: string } {
  const near = all.filter((x) => Math.abs(x.at - c.at) <= NEAR && (!x.chat || x.chat === c.id)).sort((a, b) => Math.abs(a.at - c.at) - Math.abs(b.at - c.at)), has = lines(c.text), wait = patience(), by = new Map<string, number>()
  for (const x of near) {
    const t = x.subject.trim(), no = forLog(!x.titled ? (x.tries === null ? '没有标题' : x.tries ? '标题没查成' : '标题还没查到') : x.titled > c.came + wait ? `标题查到时已经过了 ${wait / 1000} 秒` : [...t].length < SHORT ? `标题不到 ${SHORT} 个字` : has.has(t) ? '' : '标题对不上')
    if (!no) return { hit: x, why: '' }; by.set(no, (by.get(no) ?? 0) + 1)
  }
  return { hit: null, why: forLog(near.length ? `前后 ${NEAR / MINUTE} 分钟里的邮件，${[...by].map(([k, n]) => `${n} 封${k}`).join('，')}` : `前后 ${NEAR / MINUTE} 分钟里没有别的邮件可对`) }

}
