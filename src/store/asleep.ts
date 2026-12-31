// 退出了的公司，本机还留着它存下的。再登录另一家、补断开期间的聊天时，来这里看一眼：那一家退出以前已经提醒过的，不再说一遍。
import type { DatabaseSync } from 'node:sqlite'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { explain, type Log } from '../log'
import { hasInbox, inboxRoot, peek, same, type Msg } from './inbox'
import { forLog } from '../text'
const KEEP = 2000
export type Asleep = ReturnType<typeof createAsleep>
export function createAsleep(log: Log) {
  /** 只读着打开的，补完就合上：开着的时候，别处删不掉它。名字不是主人的是空的。 */
  const open = new Map<string, { org: string; db: DatabaseSync } | null>(); let timer: NodeJS.Timeout | undefined
  const close = (): void => { clearTimeout(timer); for (const x of open.values()) x?.db.close(); open.clear() }
  function get(dir: string, name: string): { org: string; db: DatabaseSync } | null {
    if (open.has(dir)) return open.get(dir)!; let x: { org: string; db: DatabaseSync } | null = null
    try { const f = path.join(dir, 'whose.json'), w = hasInbox(dir) && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as { name?: string; org?: string } : null; if (w?.name === name) x = { org: w.org || forLog('另一家'), db: peek(dir) }
 } catch (e) { log.say(`退出了的一家存下的打不开，它提醒过的可能会再说一遍：${explain(e)}`) } // 换了一个人登录的，不拿来比
    open.set(dir, x); return x
  }
  return {
    close,
    /** 这一条是哪家提醒过的，没有就是空的。还排着没交的不算：那一家退出了，不会再交。busy 是开着的那几家的文件夹，它们自己会答。 */
    told(m: Msg, name: string, busy: string[]): string {
      const root = inboxRoot(); if (!existsSync(root)) return ''; clearTimeout(timer); timer = setTimeout(close, KEEP); timer.unref?.()
      for (const e of readdirSync(root, { withFileTypes: true })) { const dir = path.join(root, e.name); if (!e.isDirectory() || busy.includes(dir)) continue; const x = get(dir, name); if (!x) continue
        try { const r = same(x.db, m); if (r && !x.db.prepare('SELECT 1 FROM pending WHERE id=?').get(`chat:${r.id}`)) return x.org } catch (err) { log.say(`退出了的一家存下的读不出来，它提醒过的可能会再说一遍：${explain(err)}`); x.db.close(); open.set(dir, null) } }
      return ''
    }
  }
}
