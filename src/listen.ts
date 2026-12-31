// 开一个 dws 收本人的事件。它一直开着，每收到一条就给一行。关掉的办法是合上它的输入，它会自己退订再退出。
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dwsEnv, errorOf, unfitNative, type Ran } from './dws'
import { explain, span, type Log } from './log'
import type { Miss } from './retry'
import { command, whole } from './shell'
import type { Rec } from './store/inbox'
import { forLog, type Text } from './text'
/** up 连着，down 断了、它自己在重连。 */
export type Link = 'up' | 'down'
/** 这几种都是连着，照 dws 1.0.74 的源码（internal/event/source/state.go）：长连接一接上，它就记成 connected。最近 60 秒没来过事件，报出来的就换个名字：没重连过的叫 idle；重连过、之后还没来过事件的叫 degraded，要等下一条事件来了才变回去。没连上的时候只会是 connecting、reconnecting、disconnected、stopped。 */
const UP = new Set(['connected', 'idle', 'degraded'])
/** 自己退出的原因。why 是中文的，照着认、写日志用；shown 是给人看的那一份：dws 和钉钉的原话照原样，插件自己补的那几句跟着界面语言。server：钉钉给的错误代号；net：没连上钉钉；login：登录用不了。其余见 retry.ts。 */
export type Ended = Miss & { why: string; shown: Text; server: string; net: boolean; login: boolean; ms: number }
/** dws 会留一个后台程序管连接，没人收了还要等 5 分钟才退，它会一直占着从 Orca 带来的端口和文件，Orca 重开时就用不了。所以先把多余的都关掉，再换成 dws（还是同一个进程）。Windows 不会这样带过去。 */
const SHELL = '/bin/bash', CLEAN = 'for f in /dev/fd/*; do n=${f##*/}; case $n in 0|1|2|*[!0-9]*) ;; *) eval "exec $n>&-";; esac; done; exec "$0" "$@"'
const READY_MS = 40000, CLOSE_MS = 1000
export type Listener = { /** patient：等它自己退订完再退，不强行结束；等不下去了，再不带 patient 叫一次，就照平常的关法。返回它是怎么退的。 */ stop(why: string, patient?: boolean): Promise<string>; /** 它接在哪个后台上，是进程编号；还不知道就是 0。 */ bus(): number }
export function listen(o: { cli: string; /** 真正做事的那个程序，直接开它能少一层外壳。没有就是 cli 自己。 */ one: string; args: string[]; log: Log; name: string; got(r: Rec): void; link(l: Link): void; ended(e: Ended): void }): Listener {
  const { log, name } = o, t0 = Date.now(), args = ['event', 'consume', ...o.args, '--flatten', '-f', 'ndjson'], tidy = process.platform !== 'win32' && existsSync(SHELL)
  if (!tidy && process.platform !== 'win32') log.say(`${name}：没有 ${SHELL}，关不掉从 Orca 带来的端口，直接开`)
  const run = command(o.one, args), child = whole(spawn(tidy ? SHELL : run.file, tidy ? ['-c', CLEAN, o.one, ...args] : run.args, { env: dwsEnv(o.cli), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: !tidy && run.shell }), run.shell)
  let stopping = '', pushed = false, sent = '', ready = false, bus = 0, downAt = 0, redials = 0, was = 0, now = '', rest = '', line = '', tail = '', bad: Error | undefined, count = 0, late = '', shut: () => void; const closed = new Promise<void>((r) => { shut = r })
  const kill = (): void => { child.kill() }, slow = setTimeout(() => { if (ready) return; late = forLog(`${READY_MS / 1000} 秒还没准备好`); log.say(`${name}：${late}，停掉它`); kill() }, READY_MS)
  /** 「准备好」只说明订阅成了，连没连上要看它另外报的状态。 */
  const tell = (state: string): void => { const l: Link | '' = !ready ? '' : UP.has(state) ? 'up' : now ? 'down' : ''; if (!l || l === now || stopping) return; now = l; log.say(`${name}：${l === 'down' ? `断了，dws 在重连（${state}）` : downAt ? `又连上了，断了 ${span(Date.now() - downAt)}，dws 自己重连了 ${Math.max(1, redials - was)} 次（${state}）` : `连上了，${Date.now() - t0}ms，后台 ${bus || '没说'}`}`); if (l === 'down') downAt = Date.now(); else was = redials; o.link(l) }
  let state = ''
  child.stdin.on('error', (e) => { if (!stopping) log.say(`${name}：它的输入断了，${explain(e)}`) })
  child.stderr.setEncoding('utf8').on('data', (d: string) => {
    tail = (tail + d).slice(-6000); line += d; const all = line.split('\n'); line = all.pop()!
    for (const l of all) { if (/^\[event\] ready /.test(l)) { ready = true; bus = Number(l.match(/ bus_pid=(\d+)/)?.[1] ?? 0); clearTimeout(slow); tell(state) } const m = l.match(/^\[event\] transport .*"state":"(\w+)"/); if (m) { state = m[1]!; redials = Number(l.match(/"reconnect_count":(\d+)/)?.[1] ?? redials); tell(state) } }
  })
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    rest += d; const all = rest.split('\n'); rest = all.pop()!
    for (const l of all) if (l.trim()) { let r: Rec; try { r = JSON.parse(l) as Rec } catch { log.say(`${name}：收到一行看不懂的，${l.length} 字，跳过`); continue } count++; o.got(r) } // 不抄内容
  })
  child.on('error', (e) => { bad = e; if (child.pid === undefined) { clearTimeout(slow); shut(); if (!stopping) o.ended({ why: explain(e), shown: explain(e), server: '', net: false, login: false, ms: 0, until: 0, held: false }) } })
  child.on('close', (code, signal) => {
    clearTimeout(slow); shut(); if (!stopping && !ready && o.one !== o.cli && (code === 126 || code === 127 || bad)) unfitNative(o.one, log) // 直接开不了，下次改用原来的
    const ms = Date.now() - t0, r: Ran = { code, signal, out: '', err: tail, bad, ms }, e = errorOf(r)
    log.say(`${name}：${stopping ? `关掉了（${stopping}）` : '自己退出了'}，${o.one} event consume，开了 ${ms}ms，收到 ${count} 条，${bad ? explain(bad) : `退出码 ${code}`}${signal ? `，信号 ${signal}` : ''}${code || late ? `，它说：${late || e.message}` : ''}`)
    if (!stopping) o.ended({ why: late || e.message, shown: late || e.shown, server: e.server,
 net: /_network$/.test(e.kind), login: /load access token|not logged in|未登录/i.test(e.message), ms, retryable: e.retryable, until: e.until, held: /_(cooldown|terminal_hold|in_flight)$/.test(e.kind) }) // 退出码 0 也可能是它的后台死了，不能当成正常结束
  })
  return { bus: () => bus, async stop(why, patient) {
    if (!stopping) { stopping = why || forLog('插件关的'); child.stdin.end() } else if (!patient && !pushed) stopping = forLog(`${stopping}；${why}`)
    if (!patient && !pushed) { pushed = true; const t = setTimeout(() => { sent = forLog('请它退才退的（SIGTERM）'); kill() }, CLOSE_MS), hard = setTimeout(() => { sent = forLog('强行结束的（SIGKILL）'); log.say(`${name}：关不掉，强行结束`); child.kill('SIGKILL') }, CLOSE_MS * 3); await closed; clearTimeout(t); clearTimeout(hard) } else await closed
    return sent || forLog('合上输入以后自己退的')

  } }
}
