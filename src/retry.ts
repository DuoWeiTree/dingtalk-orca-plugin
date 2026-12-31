// 没开成以后还试不试、什么时候试。照 dws 的规矩：它说不能试就不试，说能试最多再试两次，没说最多再试一次，时间都听它的。
// dws 在本机按「身份 + 哪一种事件」记着失败：每失败一次，下次要等得更久（半分钟、2 分钟、11 分钟、半小时），成功一次就清掉；
// 它说不能试的，直接停一小时。没到时间去试，它自己就挡下了，不会到钉钉那里。
import net from 'node:net'
import { forLog } from './text'
/** dws 没开成时给的几样。held：它自己先挡下了，这次没有到钉钉那里；until：几点以前不要再试，0 是没说。 */
export type Miss = { retryable?: boolean; until: number; held: boolean }
export const MINUTE = 60000, HOUR = 60 * MINUTE
/** 已经用掉的次数。等到点再试的那一次，之后就没有了。 */
export const SPENT = 2
/** 返回什么时候再试（0 是不再自动试），和用掉了几次。能试的用完两次以后，改成一小时一次：多半是网络或钉钉的毛病，不该要人来点。 */
export function plan(m: Miss, used: number, now = Date.now()): { next: number; used: number } {
  if (m.held) return { next: Math.max(m.until, now) + 1000, used: SPENT }
  const most = m.retryable === true ? SPENT : m.retryable === false ? 0 : 1
  if (used < most) return { next: (m.until > now ? m.until : now + MINUTE) + 1000, used: used + 1 }
  return { next: m.retryable === true ? Math.max(m.until, now + HOUR) + 1000 : 0, used }
}
/** 几点几分，往后凑整，免得写的时间到了还不行。 */
export const clock = (t: number): string => { const d = new Date(Math.ceil(t / MINUTE) * MINUTE); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
/** 网络通不通：只连一下 dws 要去的那个地方，不发东西。没通就先不让 dws 去开，免得白白记一次失败。返回空是通的，不然是原因，写进日志：连的谁、等了多久或者是哪个错误代号。 */

export function offline(ms = 5000): Promise<string> {
  const [host, port] = (process.env.DINGTALK_ORCA_NET || 'mcp.dingtalk.com:443').split(':') as [string, string]
  return new Promise((r) => { const s = net.connect({ host, port: Number(port) }), end = (why: string): void => { s.destroy(); r(why) }; s.setTimeout(ms, () => end(forLog(`${host}:${port} ${ms / 1000} 秒没连上`))); s.once('connect', () => end('')).once('error', (e: NodeJS.ErrnoException) => end(`${host}:${port} ${e.code ?? e.message}`)) })
}
