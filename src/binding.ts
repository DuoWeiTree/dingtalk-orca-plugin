// 绑定主人：面板给一个一次性口令，使用者用自己的钉钉私聊发给机器人，谁发来的谁就是主人。
// 不让人填人员 ID，因为自己查不到。先按这台电脑的钉钉登录认，认不出的才用到它。这里只管口令，不联网。
import { randomInt } from 'node:crypto'
import { lang, m, t, zhOnly, type Text } from './text'
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 去掉容易看错的 0 O 1 I L
export const BIND_MINUTES = 10, BIND_TRIES = 5
/** 口令的开头：中文界面给「绑定-」，英文界面给 BIND-（不会打中文的人也发得出来）。两种一直都认：口令可能是换语言以前给的。 */
const HEAD = /^(?:绑定|BIND)-/, headNow = (): string => (lang() === 'en' ? 'BIND-' : zhOnly('绑定-'))
export type Said = { text: string; isGroup: boolean; staffId: string; name: string }
/** why 会回给发口令的人，也写进日志：是「哪一句」，回的时候才照语言写。 */
export type Offer = { kind: 'bound'; owner: { staffId: string; name: string; boundAt: string; sure: true } } | { kind: 'ignored'; why: Text }

export function createBinding(now: () => number = Date.now) {
  let open: { code: string; until: number; misses: number } | null = null
  return {
    start(): { code: string; until: number } {
      const pick = () => LETTERS[randomInt(LETTERS.length)]
      open = { code: headNow() + Array.from({ length: 8 }, pick).join(''), until: now() + BIND_MINUTES * 60000, misses: 0 }
      return { code: open.code, until: open.until }
    },
    cancel(): void { open = null },
    /** 每条私聊都先问它。对上了就用掉，不能再用第二次。 */
    offer(x: Said): Offer {
      const no = (why: Text): Offer => ({ kind: 'ignored', why })
      if (!open) return no(m('binding.notWaiting'))
      if (now() >= open.until) { open = null; return no(m('binding.expired')) }
      const said = x.text.replace(/\s/g, '').toUpperCase()
      if (!HEAD.test(said)) return no(m('binding.notCode'))
      if (x.isGroup) return no(m('binding.inGroup')) // 群里别人看得到，会被抢先
      if (!x.staffId) return no(m('binding.noId'))
      if (said !== open.code) { if (++open.misses >= BIND_TRIES) { open = null; return no(m('binding.tooMany')) } return no(m('binding.wrong')) }
      open = null
      return { kind: 'bound', owner: { staffId: x.staffId, name: x.name.trim() || t('dt.noName'), boundAt: new Date(now()).toISOString(), sure: true } }
    }
  }
}
