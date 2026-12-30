// 开一个 dws 收本人的事件。它一直开着，每收到一条就给一行。关掉的办法是合上它的输入，它会自己退订再退出。
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dwsEnv, errorOf, unfitNative, type Ran } from './dws'
import { explain, type Log } from './log'
import type { Miss } from './retry'
import { command, whole } from './shell'
import type { Rec } from './store/inbox'
/** up 连着，down 断了、它自己在重连。 */
export type Link = 'up' | 'down'
/** idle 也是连着：dws 安静满 60 秒就这么报，再来一条又变回 connected。 */
const UP = new Set(['connected', 'idle'])
/** 自己退出的原因。server：钉钉给的错误代号；net：没连上钉钉；login：登录用不了。其余见 retry.ts。 */
export type Ended = Miss & { why: string; server: string; net: boolean; login: boolean; ms: number }
/** dws 会留一个后台程序管连接，没人收了还要等 5 分钟才退，它会一直占着从 Orca 带来的端口和文件，Orca 重开时就用不了。所以先把多余的都关掉，再换成 dws（还是同一个进程）。Windows 不会这样带过去。 */
const SHELL = '/bin/bash', CLEAN = 'for f in /dev/fd/*; do n=${f##*/}; case $n in 0|1|2|*[!0-9]*) ;; *) eval "exec $n>&-";; esac; done; exec "$0" "$@"'
const READY_MS = 40000, CLOSE_MS = 1000
export type Listener = { stop(why: string): Promise<void> }
export function listen(o: { cli: string; /** 真正做事的那个程序，直接开它能少一层外壳。没有就是 cli 自己。 */ one: string; args: string[]; log: Log; name: string; got(r: Rec): void; link(l: Link): void; ended(e: Ended): void }): Listener {
  const { log, name } = o, t0 = Date.now(), args = ['event', 'consume', ...o.args, '--flatten', '-f', 'ndjson'], tidy = process.platform !== 'win32' && existsSync(SHELL)
  if (!tidy && process.platform !== 'win32') log.say(`${name}：没有 ${SHELL}，关不掉从 Orca 带来的端口，直接开`)
  const run = command(o.one, args), child = whole(spawn(tidy ? SHELL : run.file, tidy ? ['-c', CLEAN, o.one, ...args] : run.args, { env: dwsEnv(o.cli), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: !tidy && run.shell }), run.shell)
  let stopping = '', ready = false, now = '', rest = '', line = '', tail = '', bad: Error | undefined, count = 0, late = '', shut: () => void; const closed = new Promise<void>((r) => { shut = r })
  const kill = (): void => { child.kill() }, slow = setTimeout(() => { if (ready) return; late = `${READY_MS / 1000} 秒还没准备好`; log.say(`${name}：${late}，停掉它`); kill() }, READY_MS)
  /** 「准备好」只说明订阅成了，连没连上要看它另外报的状态。 */
  const tell = (state: string): void => { const l: Link | '' = !ready ? '' : UP.has(state) ? 'up' : now ? 'down' : ''; if (!l || l === now || stopping) return; now = l; log.say(`${name}：${l === 'up' ? `连上了，${Date.now() - t0}ms` : `断了，dws 在重连（${state}）`}`); o.link(l) }
  let state = ''
  child.stdin.on('error', (e) => { if (!stopping) log.say(`${name}：它的输入断了，${explain(e)}`) })
  child.stderr.setEncoding('utf8').on('data', (d: string) => {
    tail = (tail + d).slice(-6000); line += d; const all = line.split('\n'); line = all.pop()!
    for (const l of all) { if (/^\[event\] ready /.test(l)) { ready = true; clearTimeout(slow); tell(state) } const m = l.match(/^\[event\] transport .*"state":"(\w+)"/); if (m) { state = m[1]!; tell(state) } }
  })
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    rest += d; const all = rest.split('\n'); rest = all.pop()!
    for (const l of all) if (l.trim()) { let r: Rec; try { r = JSON.parse(l) as Rec } catch { log.say(`${name}：收到一行看不懂的，${l.length} 字，跳过`); continue } count++; o.got(r) } // 不抄内容
  })
  child.on('error', (e) => { bad = e; if (child.pid === undefined) { clearTimeout(slow); shut(); if (!stopping) o.ended({ why: explain(e), server: '', net: false, login: false, ms: 0, until: 0, held: false }) } })
  child.on('close', (code, signal) => {
    clearTimeout(slow); shut(); if (!stopping && !ready && o.one !== o.cli && (code === 126 || code === 127 || bad)) unfitNative(o.one, log) // 直接开不了，下次改用原来的
    const ms = Date.now() - t0, r: Ran = { code, signal, out: '', err: tail, bad, ms }, e = errorOf(r)
    log.say(`${name}：${stopping ? `关掉了（${stopping}）` : '自己退出了'}，${o.one} event consume，开了 ${ms}ms，收到 ${count} 条，${bad ? explain(bad) : `退出码 ${code}`}${signal ? `，信号 ${signal}` : ''}${code || late ? `，它说：${late || e.message}` : ''}`)
    if (!stopping) o.ended({ why: late || e.message, server: e.server, net: /_network$/.test(e.kind), login: /load access token|not logged in|未登录/i.test(e.message), ms, retryable: e.retryable, until: e.until, held: /_(cooldown|terminal_hold|in_flight)$/.test(e.kind) }) // 退出码 0 也可能是它的后台死了，不能当成正常结束
  })
  return { async stop(why) { if (!stopping) { stopping = why || '插件关的'; child.stdin.end(); const t = setTimeout(kill, CLOSE_MS), hard = setTimeout(() => { log.say(`${name}：关不掉，强行结束`); child.kill('SIGKILL') }, CLOSE_MS * 3); await closed; clearTimeout(t); clearTimeout(hard) } else await closed } }
}
