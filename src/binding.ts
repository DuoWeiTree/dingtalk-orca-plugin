// 绑定主人：面板给一个一次性口令，使用者用自己的钉钉私聊发给机器人，谁发来的谁就是主人。
// 不让人填人员 ID，因为自己查不到。先按这台电脑的钉钉登录认，认不出的才用到它。这里只管口令，不联网。
import { randomInt } from 'node:crypto'
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 去掉容易看错的 0 O 1 I L
export const BIND_MINUTES = 10, BIND_TRIES = 5
export type Said = { text: string; isGroup: boolean; staffId: string; name: string }
export type Offer = { kind: 'bound'; owner: { staffId: string; name: string; boundAt: string; sure: true } } | { kind: 'ignored'; why: string }

export function createBinding(now: () => number = Date.now) {
  let open: { code: string; until: number; misses: number } | null = null
  return {
    start(): { code: string; until: number } {
      const pick = () => LETTERS[randomInt(LETTERS.length)]
      open = { code: `绑定-${Array.from({ length: 8 }, pick).join('')}`, until: now() + BIND_MINUTES * 60000, misses: 0 }
      return { code: open.code, until: open.until }
    },
    cancel(): void { open = null },
    /** 每条私聊都先问它。对上了就用掉，不能再用第二次。 */
    offer(m: Said): Offer {
      const no = (why: string): Offer => ({ kind: 'ignored', why })
      if (!open) return no('没有在等绑定')
      if (now() >= open.until) { open = null; return no('口令过期了') }
      const said = m.text.replace(/\s/g, '').toUpperCase()
      if (!said.startsWith('绑定-')) return no('不是口令')
      if (m.isGroup) return no('口令要私聊发，群里不算') // 群里别人看得到，会被抢先
      if (!m.staffId) return no('钉钉没给发送人的 ID')
      if (said !== open.code) { if (++open.misses >= BIND_TRIES) { open = null; return no('口令错太多次，已作废') } return no('口令不对') }
      open = null
      return { kind: 'bound', owner: { staffId: m.staffId, name: m.name.trim() || '没有名字', boundAt: new Date(now()).toISOString(), sure: true } }
    }
  }
}
