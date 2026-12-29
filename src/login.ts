// 钉钉登录：整台电脑共用一份，由 dws 保管，这里不碰登录文件。查谁登录着、扫码、换账号、退出。
import { findDws, how, installDws, installSkills, Offline, reason, runDws } from './dws'
import type { Options } from './fields'
import { explain, span, type Log } from './log'
import type { Done, Login, LoginStep } from './protocol'
import { qrPath } from './qr'
export type Who = { corpId: string; userId: string; name: string; org: string }
type Status = { authenticated?: boolean; refresh_token_valid?: boolean; reason?: string; corp_id?: string; corp_name?: string; user_id?: string; user_name?: string; refresh_expires_at?: string }
/** dws 最多只等这么久，不管二维码自己写着多久有效。 */
const LONGEST = 600000
/** 从 dws 说的话里取扫码地址和有效期。只认地址本身，不认前后的字。 */
export function readLink(text: string): { url: string; seconds: number } | null {
  const url = text.match(/^\s*(https:\/\/\S+[?&]user_code=\S+)\s*$/m)?.[1]; return url ? { url, seconds: Number(text.match(/(\d+)\s*秒后过期/)?.[1]) || 900 } : null
}
/** 没登成是因为什么。dws 的错误代号都一样，只能看它说的话。 */
export function readFailure(why: string, all: string): Pick<LoginStep, 'status' | 'admin' | 'message'> {
  const x = (status: LoginStep['status'], message = '', admin = ''): Pick<LoginStep, 'status' | 'admin' | 'message'> => ({ status, admin, message })
  if (/暂无 ?CLI ?数据访问权限|尚未开启 ?CLI ?数据访问权限/.test(why + all)) return x('DENIED', '', all.match(/组织主管理员[：:]\s*(.+)/)?.[1]?.trim() ?? '')
  if (/授权码已过期|code (has )?expired/i.test(why)) return x('EXPIRED')
  if (/拒绝了授权/.test(why)) return x('ERROR', '手机上没有同意登录')
  if (/sending request|发送请求失败|dial tcp|no such host|i\/o timeout|connection re(fused|set)|network is unreachable|TLS handshake|deadline exceeded/i.test(why)) return x('OFFLINE')
  return x('ERROR', why)
}
export function createLogin(o: { options: () => Options; log: Log; changed: (l: Login) => void; /** 每次查清楚登录着的是谁，都说一声。 */ who: (w: Who | null) => void; /** 要退出之前：先停下在用这份登录的，返回的函数在退完以后叫。 */ before: () => Promise<() => void> }) {
  const { log } = o; let now: Login = { checked: false, who: null, step: null }, me: Who | null = null, count = 0, going: { n: number; stop: AbortController; at: number } | null = null, lookedAt = 0, looking: Promise<boolean> | null = null, dead = false, said = '', until = 0
  const show = (p: Partial<Login>): void => { now = { ...now, ...p }; if (!dead) o.changed(now) }
  const step = (n: number, p: Partial<LoginStep>): void => { if (now.step?.n === n) show({ step: { ...now.step, ...p } }) }
  const same = (a: Who | null, b: Who | null): boolean => a?.corpId === b?.corpId && a?.userId === b?.userId
  /** 查谁登录着。只读：不联网，不续期，不和别的程序抢。返回这次查清楚了没有。 */
  async function ask(): Promise<boolean> {
    lookedAt = Date.now(); const cli = findDws(o.options().dwsCli), note = (s: string): void => { if (s !== said) { said = s; log.say(s) } }
    if (!cli) { me = null; until = 0; o.who(null); note('这台电脑上还没有登录工具 dws'); if (!now.checked || now.who) show({ checked: true, who: null }); return true }
    const args = ['auth', 'status', '--readonly', '-f', 'json'], r = await runDws(cli, args, 15000).done; let s: Status
    try { if (r.code !== 0) throw new Error(reason(r)); s = JSON.parse(r.out) as Status } catch (e) { note(`查钉钉登录失败：${cli} auth status，${r.bad ? explain(r.bad) : `退出码 ${r.code}`}，${explain(e)}`); if (!now.checked) show({ checked: true }); return false }
    if (!s.authenticated && s.reason && s.reason !== 'token_refresh_failed') { note(`查不清钉钉登录着没有：${s.reason}，${cli}`); if (!now.checked) show({ checked: true }); return false } // 读不出来不等于没登录，原来怎样还怎样
    const was = me; me = s.authenticated && s.corp_id && s.user_id ? { corpId: s.corp_id, userId: s.user_id, name: s.user_name || '没有名字', org: s.corp_name ?? '' } : null
    if (me) { log.hideId(me.corpId); log.hideId(me.userId) }
    until = me ? Date.parse(s.refresh_expires_at ?? '') || 0 : 0; o.who(me)
    note(me ? `钉钉登录着：公司 ${me.corpId}，用的是 ${cli}` : `钉钉没登录，用的是 ${cli}`)
    if (!now.checked || !same(was, me) || now.who?.name !== me?.name) show({ checked: true, who: me && { name: me.name, org: me.org } }); return true
  }
  const look = (): Promise<boolean> => (looking ??= ask().finally(() => { looking = null }))
  const fresh = async (): Promise<boolean> => { await looking; return look() }
  async function out(cli: string, w: Who): Promise<Error | null> {
    const resume = await o.before(); try { return await quit(cli, w) } finally { await fresh(); resume() }
  }
  async function quit(cli: string, w: Who): Promise<Error | null> {
    const args = ['auth', 'logout', '--profile', `${w.corpId}:${w.userId}`], r = await runDws(cli, args, 30000).done // 一定指明是谁，不指明会把所有账号都退掉
    log.say(`退出钉钉账号${r.code === 0 ? '成功' : '失败'}：${how(cli, args, r)}${r.code === 0 ? '' : `，它说：${reason(r)}`}`); return r.code === 0 ? null : new Error(reason(r))
  }
  async function scan(n: number, stop: AbortSignal): Promise<void> {
    await fresh(); const old = me; if (stop.aborted) return
    let cli = findDws(o.options().dwsCli)
    if (!cli) {
      if (o.options().dwsCli) throw new Error(`设置里写的登录工具用不了：${o.options().dwsCli}`)
      step(n, { status: 'TOOL' }); cli = await installDws(o.options(), log, stop); await fresh() // 文件可能是别人留下的：装好以后再看一眼是不是本来就登录着
      if (stop.aborted) return; if (me && !old) { step(n, { status: 'SUCCESS' }); return }
    }
    step(n, { status: 'CODE' }); let got = false, bad = false
    const args = ['auth', 'login', '--device', '--no-browser'], run = runDws(cli, args, LONGEST + 120000, (all) => {
      const l = got ? null : readLink(all)
      if (l) { got = true; const code = new URL(l.url).searchParams.get('user_code'); if (code) log.hideSecret(code); links.set(n, l.url); log.say(`登录二维码好了，${Math.min(l.seconds, LONGEST / 1000)} 秒内有效`); step(n, { status: 'WAITING', qr: qrPath(l.url), expiresAt: Date.now() + Math.min(l.seconds * 1000, LONGEST) }) }
      const lost = all.lastIndexOf('网络错误，继续重试') > all.lastIndexOf('等待用户授权'); if (got && lost !== bad) { bad = lost; log.say(lost ? '等扫码登录：现在问不到结果，dws 在重试' : '等扫码登录：又问得到结果了'); step(n, { message: lost ? '现在问不到结果（连不上网络），会一直重试' : '' }) }
    }), kill = (): void => { run.child.kill() }
    stop.addEventListener('abort', kill, { once: true }); const r = await run.done; stop.removeEventListener('abort', kill); links.delete(n)
    if (stop.aborted) return
    if (r.code !== 0) {
      const f = readFailure(reason(r), r.err); log.say(`登录没成：${how(cli, args, r)}，归为 ${f.status}，它说：${reason(r)}`)
      step(n, { ...f, message: log.mask(f.message), ...(f.status !== 'EXPIRED' && { qr: null }) }); return
    }
    if (!await fresh() || !me) { log.say(`登录命令说成了，但查下来还没登录：${how(cli, args, r)}`); step(n, { status: 'ERROR', qr: null, message: '钉钉说登录好了，但这台电脑上没查到，请再试一次' }); return }
    log.say(`登录成功：${how(cli, args, r)}`)
    if (old && !same(old, me)) await out(cli, old) // 新的成了才退旧的，中途放弃不影响原来的
    await installSkills(cli, log); step(n, { status: 'SUCCESS', qr: null })
  }
  const links = new Map<number, string>()
  /** 不等了。为什么、等了多久，当场就记，插件马上要停也来得及。 */
  const cancel = (why: string): void => { if (!going) return; log.say(`登录取消了：${why}，等了 ${span(Date.now() - going.at)}，停在 ${now.step?.status ?? '没有开始'}`); going.stop.abort(); going = null }
  return {
    now: (): Login => now, look, /** 登录到什么时候为止，不知道就是 0。dws 平常会自己续。 */ until: (): number => until,
    /** 界面开着时隔一会儿看一次：可能有人在别处登录或退出了。 */
    here(): void { if (!going && Date.now() - lookedAt > 20000) void look() },
    link: (): string => (now.step && links.get(now.step.n)) ?? '',
    start(): void {
      if (going && now.step && now.step.status !== 'WAITING') return // 正在准备，不用从头来
      cancel('换一个码'); const n = ++count, mine = going = { n, stop: new AbortController(), at: Date.now() }; show({ step: { n, status: 'ENV', qr: null, expiresAt: 0, admin: '', message: '' } })
      scan(n, mine.stop.signal).catch((e: unknown) => { if (mine.stop.signal.aborted) { log.say(`登录取消以后停下来了：${explain(e)}`); return } log.say(`登录没成：${explain(e)}`); step(n, { status: e instanceof Offline ? 'OFFLINE' : 'ERROR', qr: null, message: log.mask((e as Error).message) }) }).finally(() => { if (going === mine) going = null })
    },
    close(): void { cancel('点了返回'); show({ step: null }) },
    async leave(): Promise<Done> {
      cancel('要退出登录'); await fresh(); const cli = findDws(o.options().dwsCli); if (!cli || !me) return { ok: false, message: '现在没有登录' }
      const bad = await out(cli, me); show({ step: null }); return bad ? { ok: false, message: log.mask(`没退成：${bad.message}`) } : { ok: true, message: '已退出当前钉钉账号' }
    },
    /** 这个人是不是登录着的人：公司和人都要对上。先和记着的比，对得上再现查一次，免得刚退出了还认。 */
    async isMe(corpId: string, staffId: string): Promise<boolean> {
      const match = (): boolean => !!corpId && !!staffId && me?.corpId === corpId && me.userId === staffId
      if (now.checked && !match()) return false
      return await fresh() && match()
    },
    stop(): void { cancel('插件要停了'); dead = true }
  }
}
