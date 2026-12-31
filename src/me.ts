// 认出主人在钉钉消息里的编号（openDingTalkId），用来分清哪些是主人自己发的。
// 先问钉钉「我是谁」，它直接给。没给，就拿收到过的、名字和主人一样的编号去反查员工号，和登录的人一样才算：同名的同事、机器人都过不了。
// 两样都没成就是没认准，不猜：这时按名字拦，全自动先不发。
import { explain, type Log } from './log'
import type { Inbox, Rec } from './store/inbox'
import { forLog } from './text'
const MINUTE = 60000, WAITS = [1, 5, 30]
/** 一次最多反查几个，免得把钉钉的次数用光。 */
const MOST = 5
export function createMe(o: {
  log: Log; box: () => Inbox | null; who: () => { userId: string; name: string } | null
  ask: (args: string[]) => Promise<{ x: Rec; line: string }>
  /** 认准了，或者发现存着的不对。 */
  changed: () => void
}) {
  const { log } = o; let busy: Promise<boolean> | null = null, tries = 0, next = 0, sure: Inbox | null = null, seen: Inbox | null = null, again = false; const not = new Set<string>()
  /** 问「我是谁」。给的编号要和登录的人的员工号写在一起才用。回应里有手机号，不进日志。 */
  async function whoami(userId: string): Promise<string> {
    const { x, line } = await o.ask(['contact', 'user', 'get-self', '-f', 'json']), all = pairs(x), one = all.find((p) => p.userId === userId)
    if (one) log.hideId(one.id); log.say(`问钉钉主人的编号：${line}，${one ? '有' : all.length ? '给的不是登录的人' : '回应里没有编号'}`); return one?.id ?? ''
  }
  /** 反查这个编号是谁。机器人和查不到的，钉钉照样说成功，只是没有员工号。 */
  async function mine(id: string, userId: string): Promise<boolean> {
    log.hideId(id); const { x, line } = await o.ask(['contact', 'user', 'get-by-open-dingtalk-id', '--id', id, '-f', 'json']); if (x.success !== true) throw new Error(forLog(`${line}，没说成功`))

    const got = typeof x.user_id === 'string' ? x.user_id : '', yes = got === userId; log.say(`反查一个编号是不是主人：${line}，${yes ? '是' : got ? '是别人' : '没有员工号，不是主人'}`); if (!yes) not.add(id); return yes
  }
  async function go(): Promise<boolean> {
    const b = o.box(), w = o.who(); if (!b || !w) return false; const had = b.get('me'), was = b.self(); if (was && sure === b) return true; if (seen !== b) { seen = b; not.clear(); tries = next = 0 } // 换了账号，从头来
    const same = (): boolean => o.box() === b, bad: string[] = [], safe = async <T>(f: Promise<T>): Promise<T | null> => { try { return await f } catch (e) { bad.push(explain(e)); return null } }
    const keep = (id: string): true => {
      if (had && had !== id) log.say('存着的主人编号不对，已经换掉'); b.set('me', id); b.set('me.ok', '1'); sure = b; tries = next = 0; const n = b.pending.drop(id)
      if (was !== id) { log.say(`认准主人在消息里的编号了${n ? `，排着的里面有 ${n} 条是主人自己发的，不交了` : ''}`); o.changed() } return true
    }
    if (Date.now() >= next) {
      const id = await safe(whoami(w.userId)); if (!same()) return false; if (id) return keep(id)
      if (had) {
        const yes = await safe(mine(had, w.userId)); if (!same()) return false; if (yes) return keep(had)
        if (yes === false) { b.set('me', ''); b.set('me.ok', ''); log.say('存着的主人编号不对，已经清掉，重新认'); if (was) o.changed() }
      }
    }
    for (const id of b.named(w.name).filter((x) => x !== had && !not.has(x)).slice(0, MOST)) { const yes = await safe(mine(id, w.userId)); if (!same()) return false; if (yes) return keep(id) }
    if (Date.now() >= next) { const m = WAITS[Math.min(WAITS.length - 1, tries++)]!; next = Date.now() + m * MINUTE; log.say(`${b.self() ? '存着的主人编号这次没核对成，先照用' : '还没认准主人的编号，先按名字认'}，${m} 分钟后再认${bad.length ? `：${bad.join('；')}` : ''}`) }
    return !!b.self()
  }
  return {
    /** 认一遍，返回认准了没有。每次启动都把存着的重新核对一遍。正在认的时候又来叫，认完再来一遍：新来的那条可能就是主人的。 */
    look(now = false): Promise<boolean> {
      if (now) next = 0; if (busy) { again = true; return busy }
      busy = (async () => { try { for (;;) { again = false; const yes = await go(); if (yes || !again) return yes } } catch (e) { log.say(`认主人的编号时出错：${explain(e)}`); return false } finally { busy = null } })(); return busy
    },
    /** 该认了没有：没认准，或者这次启动还没核对过。 */
    due: (): boolean => { const b = o.box(); return !!b && (!b.self() || sure !== b) && (seen !== b || Date.now() >= next) }
  }
}
/** 写在一起的编号和员工号，不管套了几层。 */
function pairs(v: unknown): { id: string; userId: string }[] {
  if (!v || typeof v !== 'object') return []; const { openDingTalkId: id, userId } = v as Rec
  return [...(typeof id === 'string' && id && typeof userId === 'string' && userId ? [{ id, userId }] : []), ...Object.values(v).flatMap(pairs)]
}
