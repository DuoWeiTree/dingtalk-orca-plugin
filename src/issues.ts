// 最近的问题：正在发生的，和已经恢复的。记在统一目录里，重开 Orca 还看得到。
import { existsSync, readFileSync } from 'node:fs'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
/** act：点一下能做什么。reconnect 重新扫码；retry 再试一次；settings 去设置里处理；events 去个人事件那一页；login 重新扫码登录；空的就是只能看。 */
export type Act = 'reconnect' | 'retry' | 'settings' | 'events' | 'login' | ''
/** 现在有的一个问题。key 一样就是同一个。 */
export type Trouble = { key: string; source: string; level: 'danger' | 'warning'; badge: string; msg: string; act: Act; botId: string; id: string }
export type Issue = Trouble & { at: number; /** 什么时候恢复的，0 是还没有。 */ endAt: number }
const KEEP = 50, SAME_MS = 600000
export function createIssues(log: Log, now: () => number = Date.now) {
  let all: Issue[] = [], file = ''
  const save = (): void => { if (file) try { writePrivate(file, JSON.stringify(all)) } catch (e) { log.say(`最近的问题没存下来：${explain(e)}`) } }
  return {
    all: (): Issue[] => all,
    open(f: string): void {
      if (file) return; file = f
      try { const x = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as unknown : []; if (Array.isArray(x)) all = [...all, ...(x as Issue[]).filter((i) => typeof i?.key === 'string' && typeof i.at === 'number' && typeof i.endAt === 'number' && typeof i.msg === 'string')].slice(0, KEEP) } catch (e) { log.say(`最近的问题读不出来，从头记：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) }
    },
    /** 和现在的情况对一遍：新来的记上，没了的算恢复。十分钟里又犯的接着原来那条。 */
    sync(cur: Trouble[]): void {
      const t = now(), before = JSON.stringify(all), keys = new Set(cur.map((c) => c.key))
      all = all.map((i) => (i.endAt || keys.has(i.key) ? i : { ...i, endAt: t }))
      for (const c of cur) { const i = all.findIndex((x) => x.key === c.key && (!x.endAt || t - x.endAt < SAME_MS)); if (i < 0) all.unshift({ ...c, at: t, endAt: 0 }); else all[i] = { ...all[i]!, ...c, endAt: 0 } }
      all = [...all.filter((i) => !i.endAt), ...all.filter((i) => i.endAt)].slice(0, KEEP).sort((a, b) => b.at - a.at); if (JSON.stringify(all) !== before) save()
    },
    clear(): void { all = all.filter((i) => !i.endAt); save() },
    reset(): void { all = []; file = '' }
  }
}
