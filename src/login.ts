// 钉钉登录：整台电脑共用，由 dws 保管，这里不碰登录文件。可以同时登录几家公司：扫码是再加一家，不退别家；退出只退指明的那一家。
// 默认账号是没写明哪一家时 dws 用的。插件自己的每条命令都写明，不靠它；bot 直接用 dws 时靠它，所以登录完要把它换回原来的。
import { errorOf, findDws, how, installDws, Offline, offer, reason, runDws } from './dws'
import type { Options } from './fields'
import { explain, span, type Log } from './log'
import type { Done, Login, LoginStep } from './protocol'
import { qrPath } from './qr'
import { accountKey } from './store/inbox'
import { forLog, inZh, m, t, Told, whyOf, zhOnly, type Text } from './text'
/** 拿一个人和这台电脑的钉钉登录对，对出来怎样，why 只写进日志。 */
export type Match = { is: 'me' | 'other' | 'unknown'; why: string }
export type Who = { corpId: string; userId: string; name: string; org: string }
/** 登录着的一家。key 是给界面和文件用的代号；label 是写给人看的，几家同名时带上人名；expired 是登录过期了，要重新扫码；until 是登录到什么时候，不知道就是 0。 */
export type Entry = Who & { key: string; label: string; current: boolean; state: 'ok' | 'expired'; until: number; /** 什么时候登录的，不知道就是 0。 */ since: number }
type Row = { lastLoginAt?: string; corpId?: string; corpName?: string; userId?: string; userName?: string; status?: string; refreshExpAt?: string; isCurrent?: boolean }
/** dws 最多只等这么久，不管二维码自己写着多久有效。 */
const LONGEST = 600000
/** 从 dws 说的话里取扫码地址和有效期。只认地址本身，不认前后的字。 */
export function readLink(text: string): { url: string; seconds: number } | null {
  const url = text.match(/^\s*(https:\/\/\S+[?&]user_code=\S+)\s*$/m)?.[1]; return url ? { url, seconds: Number(text.match(/(\d+)\s*秒后过期/)?.[1]) || 900 } : null
}
/** 在浏览器里登录的网址，和登录完要跳回来的本机地址。 */
export function readPage(text: string): { url: string; back: string } | null {
  const url = text.match(/^\s*(https:\/\/\S+[?&]redirect_uri=\S+)\s*$/m)?.[1]; return url ? { url, back: new URL(url).searchParams.get('redirect_uri')! } : null
}
/** 浏览器登录走到哪了，看 dws 最后说的是哪一句。 */
export function readPlace(all: string): 'BROWSER' | 'APPLY' | 'APPROVING' {
  const at = (...w: string[]): number => Math.max(...w.map((x) => all.lastIndexOf(x))), ask = at(zhOnly('请在浏览器中提交授权申请'), zhOnly('等待提交申请中')), wait = at(zhOnly('等待管理员审批中'))
  return ask < 0 && wait < 0 ? 'BROWSER' : wait > ask ? 'APPROVING' : 'APPLY'
}
/** 没登成是因为什么。dws 的错误代号都一样，只能看它说的话：dws 固定用中文跑，照中文认，不跟界面语言走。
 *  钉钉的原话、管理员的名字照原样给人看；插件自己的说法是「哪一句」。shown 是 why 给人看的那一份（errorOf 的 shown），没给就是 why 本身。 */
export function readFailure(why: string, all: string, shown: Text = why): Pick<LoginStep, 'status' | 'admin' | 'message'> {
  const x = (status: LoginStep['status'], message: Text = '', admin = ''): Pick<LoginStep, 'status' | 'admin' | 'message'> => ({ status, admin, message })
  // 这两句的字面和意思是反的（看 dws 源码 classifyDenialReason）：「该组织尚未开启CLI…」是公司开了、没给这个人；「您暂无…」是公司没开，或者没查清
  const admin = all.match(/组织主管理员[：:]\s*(.+)/)?.[1]?.trim() ?? ''
  if (/尚未开启CLI数据访问权限/.test(why + all)) return x('LIMITED', original(why), admin)
  if (/暂无 ?CLI ?数据访问权限|尚未开启 CLI 数据访问权限/.test(why + all)) return x('DENIED', original(why), admin)
  if (/授权码已过期|code (has )?expired/i.test(why)) return x('EXPIRED')
  if (/拒绝了授权/.test(why)) return x('ERROR', m('login.refused'))
  if (/sending request|发送请求失败|dial tcp|no such host|i\/o timeout|connection re(fused|set)|network is unreachable|TLS handshake|deadline exceeded/i.test(why)) return x('OFFLINE')
  return x('ERROR', typeof shown === 'string' ? original(shown) : shown)
}
/** 钉钉说的原话，去掉 dws 加在前面的英文。 */
const original = (why: string): string => why.replace(/^(device authorization failed|dingtalk login failed):\s*/, '')
/** 浏览器登录没成。dws 前面说过的话里也有「尚未开启」，所以只看最后的原因；等到时间了不能当成没网。 */
export function readWebFailure(why: string, all: string, shown: Text = why): ReturnType<typeof readFailure> {
  const said = original(why), x = (status: LoginStep['status'], message: Text = ''): ReturnType<typeof readFailure> => ({ status, admin: '', message }), late = /^(context deadline exceeded|操作超时.*|授权超时.*)$/.test(said)
  if (late && readPage(all)) return readPlace(all) === 'APPROVING' ? x('UNAPPROVED') : x('ERROR', /^context/.test(said) ? m('login.web.timeout') : said)
  return /未收到授权码/.test(said) ? x('ERROR', m('login.web.refused')) : readFailure(why, '', shown)
}
/** 扫过以后 dws 说的那几行，记日志用：不要网址，不要管理员的名字。 */
export const told = (err: string): string => {
  const lines = err.replace(/\x1b\[[0-9;]*m/g, '').split(/^\{|\{(?=\n {2}"error")/m)[0]!.split(/[\r\n]+/).map((l) => l.replace(/\s*\(\d+s\/\d+s\)/, '').trim()).filter((l, i, a) => l && l !== a[i - 1]), at = lines.map((l) => /等待用户授权|等待授权中/.test(l)).lastIndexOf(true)
  return lines.slice(at + 1).filter((l) => !/https?:|user_code/.test(l)).map((l) => l.replace(/(组织主管理员[：:]).+/, forLog('$1（名字写在面板上）')).slice(0, 200)).slice(-12).join(forLog(' ／ '))
}
/** dws 说的那份名单，整理成登录着的几家。was 是上次的：有一家这次读不出来（密码库锁着），原来怎样还怎样。odd 是没法用的，只写进日志。
 *  公司名、人名照原样；钉钉没给名字时补的那几个字，照查的时候的界面语言写，下次再查会换。 */
export function readList(rows: Row[], was: Entry[], now = Date.now()): { all: Entry[]; odd: string[] } {
  const odd: string[] = [], all = rows.flatMap((p): Entry[] => {
    const { corpId = '', userId = '', status = '' } = p, org = p.corpName ?? '', key = accountKey(corpId, userId), old = was.find((x) => x.key === key)
    if (!corpId || !userId) { odd.push(forLog(`「${org || '没写名字的公司'}」没写是哪个人，用不了`)); return [] }
    if (status === 'unavailable') { odd.push(forLog(`「${org}」的登录读不出来${old ? '，先照原来的' : ''}`)); return old ? [{ ...old, current: !!p.isCurrent }] : [] }
    const until = Math.max(0, Date.parse(p.refreshExpAt ?? '') || 0) // 它说的 expired 是短的那个过期了，平常会自己续；到了这个时候才是真要重新登录
    return [{ corpId, userId, name: p.userName || t('login.noName'), org, key, label: org || t('login.noOrg'), current: !!p.isCurrent, state: status === 'revoked' || (until > 0 && until < now) ? 'expired' : 'ok', until, since: Math.max(0, Date.parse(p.lastLoginAt ?? '') || 0) }]
  })
  return { all: all.map((x) => (all.some((y) => y !== x && y.label === x.label) ? { ...x, label: t('login.labelWithName', { label: x.label, name: x.name }) } : x)), odd }
}
export function createLogin(o: { options: () => Options; log: Log; changed: (l: Login) => void; /** 每次查清楚登录着哪几家，都说一声。 */ who: (all: Entry[]) => void; /** 要退出这一家之前：先停下在用它的，返回的函数在退完以后叫。 */ before: (key: string) => Promise<() => void>; /** 用平时的浏览器打开，打不开返回 false。 */ browse: (url: string) => Promise<boolean>; /** 刚下载好 dws。 */ tool: () => void }) {
  const { log } = o; let now: Login = { checked: false, who: null, all: [], step: null }, list: Entry[] = [], /** 最近一次查，没有一家读不出来的。 */ clear = true, count = 0, going: { n: number; stop: AbortController; at: number } | null = null, lookedAt = 0, looking: Promise<boolean> | null = null, dead = false, said = '', /** 默认账号没换成，本来该是哪家。 */ stray: { key: string; label: string } | null = null
  const show = (p: Partial<Login>): void => { now = { ...now, ...p }; if (!dead) o.changed(now) }
  const step = (n: number, p: Partial<LoginStep>): void => { if (now.step?.n === n) show({ step: { ...now.step, ...p } }) }
  /** 给人看之前打码：钉钉和系统的原话里可能带着编号；插件自己的说法里没有。 */
  const safe = (x: Text): Text => (typeof x === 'string' ? log.mask(x) : x)
  const good = (): Entry[] => list.filter((x) => x.state === 'ok'), /** 面板上显示的、没说退哪家时退的：默认的那一家。它不能用了，就是第一家能用的。 */ main = (): Entry | null => good().find((x) => x.current) ?? good()[0] ?? null
  function update(all: Entry[]): void {
    list = all; if (stray && all.some((x) => x.key === stray!.key && x.current)) stray = null; if (stray && !all.some((x) => x.key === stray!.key)) stray = null; o.who(all); const w = main(), next = { who: w && { name: w.name, org: w.org }, all: all.map(({ key, org, name, current, state, until }) => ({ key, org, name, current, state, until })) }
    if (!now.checked || JSON.stringify([now.who, now.all]) !== JSON.stringify([next.who, next.all])) show({ checked: true, ...next })
  }
  /** 查登录着哪几家。只读：不联网，不续期。返回这次查清楚了没有。 */
  async function ask(): Promise<boolean> {
    lookedAt = Date.now(); const cli = findDws(o.options().dwsCli), note = (s: string): void => { if (s !== said) { said = s; log.say(s) } }
    if (!cli) { update([]); note(forLog('这台电脑上还没有登录工具 dws')); return true }
    const args = ['profile', 'list', '-f', 'json'], r = await runDws(cli, args, 15000).done; let rows: Row[]
    try { if (r.code !== 0) throw new Error(reason(r)); const x = JSON.parse(r.out) as { profiles?: Row[] }; if (!Array.isArray(x.profiles)) throw new Error(forLog('回应里没有名单')); rows = x.profiles } catch (e) { note(forLog(`查钉钉登录失败：${cli} profile list，${r.bad ? explain(r.bad) : `退出码 ${r.code}`}，${explain(e)}`)); if (!now.checked) show({ checked: true }); return false }
    for (const x of rows) for (const id of [x.corpId, x.userId]) if (id) log.hideId(id)
    const { all, odd } = readList(rows, list); clear = !odd.length; const bad = odd.length ? forLog(`。${odd.join('；')}`) : ''
    if (!all.length && odd.length) { note(forLog(`查不清钉钉登录着没有，用的是 ${cli}${bad}`)); if (!now.checked) show({ checked: true }); return false } // 读不出来不等于没登录
    update(all); note(forLog(all.length ? `钉钉登录着${all.length > 1 ? ` ${all.length} 家` : ''}：${all.map((x) => `「${x.label}」公司 ${x.corpId}${x.current && all.length > 1 ? '（默认）' : ''}${x.state === 'expired' ? '（登录过期了）' : ''}`).join('、')}，用的是 ${cli}${bad}` : `钉钉没登录，用的是 ${cli}`)); return true
  }
  const look = (): Promise<boolean> => (looking ??= ask().finally(() => { looking = null }))
  const fresh = async (): Promise<boolean> => { await looking; return look() }
  /** 退出一家。成了是 null；没成，返回给人看的原因。 */
  async function out(cli: string, w: Entry): Promise<Text | null> {
    const resume = await o.before(w.key); try { return await quit(cli, w) } finally { await fresh(); await settle(cli, w); resume() }
  }
  async function quit(cli: string, w: Entry): Promise<Text | null> {
    const args = ['auth', 'logout', '--profile', `${w.corpId}:${w.userId}`], r = await runDws(cli, args, 30000).done // 一定指明是谁，不指明会把所有账号都退掉
    log.say(`退出「${w.label}」${r.code === 0 ? '成功' : '失败'}：${how(cli, args, r)}${r.code === 0 ? '' : `，它说：${reason(r)}`}`); return r.code === 0 ? null : errorOf(r).shown
  }
  /** 把默认账号换成这一家。why 只写进日志。成了是 null；没成，返回给人看的原因。 */
  async function turnTo(cli: string, w: Entry, why: string): Promise<Text | null> {
    const from = list.find((x) => x.current)?.label, args = ['profile', 'switch', `${w.corpId}:${w.userId}`]; log.say(`默认账号要从${from ? `「${from}」` : '没有'}换成「${w.label}」，因为${why}`); const r = await runDws(cli, args, 30000).done; await fresh(); const e = r.code !== 0 ? errorOf(r) : null, shown: Text = e ? e.shown : list.some((x) => x.key === w.key && x.current) ? '' : m('login.prefer.unchanged'), bad = e ? e.message : inZh(shown)
    stray = bad ? { key: w.key, label: w.label } : null; log.say(`默认账号换成「${w.label}」${bad ? '失败' : '成功'}：${how(cli, [...args.slice(0, 2), '-'], r)}${bad && `，${r.code ? '它说：' : ''}${bad}`}`); return bad ? shown : null
  }
  /** 退掉的是默认那一家：dws 会自己换成别家；它没换的话，这里补选一家，不然 bot 直接用 dws 会失败。 */
  async function settle(cli: string, w: Entry): Promise<void> {
    if (!w.current || list.some((x) => x.key === w.key)) return; const next = list.find((x) => x.current), first = [...good()].sort((a, b) => a.since - b.since)[0] // 剩下的里面最早登录的
    if (next) log.say(`退出的「${w.label}」是默认账号，dws 已经把默认换成「${next.label}」`); else if (first) await turnTo(cli, first, forLog(`退出的「${w.label}」是默认账号，dws 没有选新的，选剩下的里面最早登录的`))
  }
  async function scan(n: number, stop: AbortSignal, web: boolean, agreed: boolean): Promise<void> {
    await fresh(); const had = good().length, old = list.find((x) => x.current); if (stop.aborted) return
    let cli = findDws(o.options().dwsCli)
    if (!cli) {
      if (o.options().dwsCli) throw new Told(m('login.tool.bad', { path: o.options().dwsCli }))
      const tool = offer(o.options()); if (tool && !agreed) { log.say(`这台电脑上没有 dws，先问要不要下载：版本 ${tool.version}，约 ${tool.mb} MB，从 ${tool.from}，放到 ${tool.place}`); step(n, { status: 'ASK', tool }); return }
      step(n, { status: 'TOOL' }); cli = await installDws(o.options(), log, stop); o.tool(); await fresh() // 文件可能是别人留下的：装好以后再看一眼是不是本来就登录着
      if (stop.aborted) return; if (main() && !had) { step(n, { status: 'SUCCESS' }); return }
    }
    step(n, { status: 'CODE' }); let got = false, bad = false
    const args = ['auth', 'login', ...(web ? [] : ['--device']), '--no-browser'], run = runDws(cli, args, LONGEST + 120000, (all) => {
      if (web) { page(n, all); return }
      const l = got ? null : readLink(all)
      if (l) { got = true; const code = new URL(l.url).searchParams.get('user_code'); if (code) log.hideSecret(code); links.set(n, l.url); log.say(`登录二维码好了：dws 最多等 ${LONGEST / 1000} 秒，过了就要换一个码。钉钉写的有效期是 ${l.seconds} 秒${l.seconds * 1000 > LONGEST ? '，等不到那么久' : ''}`); step(n, { status: 'WAITING', qr: qrPath(l.url), expiresAt: Date.now() + Math.min(l.seconds * 1000, LONGEST) }) }
      const lost = all.lastIndexOf(zhOnly('网络错误，继续重试')) > all.lastIndexOf(zhOnly('等待用户授权')); if (got && lost !== bad) { bad = lost; log.say(lost ? '等扫码登录：现在问不到结果，dws 在重试' : '等扫码登录：又问得到结果了'); step(n, { message: lost ? m('login.retrying') : '' }) }
    }), kill = (): void => { run.child.kill() }
    stop.addEventListener('abort', kill, { once: true }); const r = await run.done; stop.removeEventListener('abort', kill); links.delete(n)
    if (stop.aborted) return
    if (r.code !== 0) {
      const e = errorOf(r), f = (web ? readWebFailure : readFailure)(e.message, r.err, e.shown); log.say(`登录没成：${how(cli, args, r)}，归为 ${f.status}，它说：${e.message}。${f.status === 'EXPIRED' ? `括号里的是钉钉写的有效期，实际等了 ${span(r.ms)}。` : ''}${f.status === 'DENIED' || f.status === 'LIMITED' ? 'dws 没说授权到了哪家公司。' : ''}扫码以后的原话：${told(r.err) || '没有'}`)
      step(n, { ...f, link: '', message: safe(f.message), ...(f.status !== 'EXPIRED' && { qr: null }) }); return
    }
    const known = await fresh(), added = list.find((x) => x.current && x.state === 'ok') // 刚登录的那一家，dws 一定会把它变成默认的
    if (!known || !added) { log.say(`登录命令说成了，但查下来还没登录：${how(cli, args, r)}`); step(n, { status: 'ERROR', qr: null, message: m('login.notFound') }); return }
    log.say(`登录成功：${how(cli, args, r)}，授权到的公司：${added.org || 'dws 没说是哪家'}，现在一共登录着 ${good().length} 家`)
    const before = old && old.key !== added.key ? list.find((x) => x.key === old.key) : undefined // 默认账号不能因为多登录一家就悄悄变了
    if (before?.state === 'ok') await turnTo(cli, before, forLog(`刚登录了「${added.label}」，dws 把默认换成了它，换回原来的`)); else if (before) log.say(`默认账号从「${before.label}」变成「${added.label}」：原来那一家的登录过期了，不换回去`)
    step(n, { status: 'SUCCESS', qr: null, link: '', who: { name: added.name, org: added.org } })
  }
  /** 浏览器登录：拿到网址就打开，以后跟着 dws 说的换屏。屏幕上写的 600 秒不能信，它一共只等 6 分钟。 */
  function page(n: number, all: string): void {
    const p = readPage(all); if (!p || now.step?.n !== n) return
    if (!links.has(n)) { links.set(n, p.url); log.say(`浏览器登录的网址好了，登录完跳回 ${p.back}`); step(n, { status: 'BROWSER' }); void o.browse(p.url).then((ok) => { if (!ok && now.step?.status === 'BROWSER') step(n, { status: 'UNOPENED', link: p.url }) }) }
    const at = readPlace(all); if (at === 'BROWSER' || at === now.step.status) return
    links.set(n, p.back); log.say(at === 'APPLY' ? '浏览器登录：这家公司还没开通，等人申请或者换一家' : '浏览器登录：已经申请，等管理员批准'); step(n, { status: at, link: '' }) // 回到本机那一页，申请的表还在上面
  }
  const links = new Map<number, string>()
  /** 不等了。为什么、等了多久，当场就记，插件马上要停也来得及。why 只写进日志。 */
  const cancel = (why: string): void => { if (!going) return; log.say(`登录取消了：${why}，等了 ${span(Date.now() - going.at)}，停在 ${now.step?.status ?? '没有开始'}`); going.stop.abort(); going = null }
  return {
    now: (): Login => now, look, /** 登录着的几家，过期的也在里面。 */ all: (): Entry[] => list, /** 默认账号该是哪家却没换成；空的就是没事。 */ stray: (): string => stray?.label ?? '',
    /** 界面开着时隔一会儿看一次：可能有人在别处登录或退出了。 */
    here(): void { if (!going && Date.now() - lookedAt > 20000) void look() },
    link: (): string => (now.step && links.get(now.step.n)) ?? '',
    /** agreed：人看过要下载什么，点了「下载」。 */
    start(web = false, agreed = false): void {
      if (going && now.step?.web === web && ['ENV', 'TOOL', 'CODE'].includes(now.step.status)) return // 正在准备，不用从头来
      cancel(forLog(now.step?.web === web ? web ? '重新登录' : '换一个码' : web ? '改用浏览器' : '改用二维码')); const n = ++count, mine = going = { n, stop: new AbortController(), at: Date.now() }; show({ step: { n, web, link: '', tool: null, status: 'ENV', qr: null, expiresAt: 0, admin: '', message: '' } })
      scan(n, mine.stop.signal, web, agreed).catch((e: unknown) => { if (mine.stop.signal.aborted) { log.say(`登录取消以后停下来了：${explain(e)}`); return } log.say(`登录没成：${explain(e)}`); step(n, { status: e instanceof Offline ? 'OFFLINE' : 'ERROR', qr: null, message: safe(whyOf(e)) }) }).finally(() => { if (going === mine) going = null })
    },
    close(): void { cancel(forLog('点了返回')); show({ step: null }) },
    /** 退出一家。没说是哪家，就是面板上显示的那一家。 */
    async leave(key = ''): Promise<Done> {
      cancel(forLog('要退出登录')); await fresh(); const cli = findDws(o.options().dwsCli), w = key ? list.find((x) => x.key === key) : main() ?? list[0]; if (!cli || !w) return { ok: false, message: m(key && list.length ? 'login.gone' : 'login.none') }
      log.say(`要退出「${w.label}」：人点的，别的 ${list.length - 1} 家不动`); const bad = await out(cli, w); show({ step: null }); return bad !== null ? { ok: false, message: m('login.leave.failed', { why: safe(bad) }) } : { ok: true, message: list.length ? m('login.leave.done', { label: w.label }) : m('login.leave.doneAll') }
    },
    /** 换默认账号。 */
    async prefer(key: string): Promise<Done> {
      await fresh(); const cli = findDws(o.options().dwsCli), w = list.find((x) => x.key === key); if (!cli || !w) return { ok: false, message: m('login.gone') }
      if (w.state !== 'ok') return { ok: false, message: m('login.expired', { label: w.label }) }; if (w.current) return { ok: true, message: '' }
      const bad = await turnTo(cli, w, forLog('人点的')); return bad !== null ? { ok: false, message: m('login.prefer.failed', { why: safe(bad) }) } : { ok: true, message: m('login.prefer.done', { label: w.label }) }
    },
    /** 这个人是不是登录着的人：和登录着的每一家对，公司和人都要对上。me 是；other 是同一家公司的别人；unknown 分不出，不许猜。
     *  说是之前总要现查一次，免得刚退出了还认；careful：说不是之前也现查。 */
    async whois(corpId: string, staffId: string, careful = false): Promise<Match> {
      if (!corpId || !staffId) return { is: 'unknown', why: forLog(`钉钉没给${corpId ? '人员' : '公司'}编号`) }
      const judge = (): Match => { const all = good(), mine = all.filter((x) => x.corpId === corpId); return !all.length ? { is: 'unknown', why: forLog('这台电脑没有登录钉钉') } : !mine.length ? { is: 'unknown', why: forLog(`公司和这台电脑的钉钉登录不一样${all.length > 1 ? `，${all.length} 家都对不上` : ''}`) } : mine.some((x) => x.userId === staffId) ? { is: 'me', why: forLog(`公司和人都和这台电脑的钉钉登录一样${all.length > 1 ? `，是「${mine[0]!.org}」` : ''}`) } : { is: 'other', why: forLog('公司一样，人不是登录着的那个') } }
      if (now.checked && !careful && judge().is !== 'me') return judge()
      if (!await fresh()) return { is: 'unknown', why: forLog('这次没查清钉钉登录') }; const got = judge(); return got.is === 'unknown' && !clear ? { is: 'unknown', why: forLog(`${got.why}，但有一家的登录读不出来`) } : got
    },
    stop(): void { cancel(forLog('插件要停了')); dead = true }
  }
}
