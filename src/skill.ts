// 把给 AI 的技能放进共用的技能文件夹，和收走。要不要放、放哪些，由 ai.ts 定；这里只管放得稳、收得干净。
// 插件停了就收走（停用、更新、卸载、退出 Orca 都会先停），下次启动再放。认得出是自己放的才动；放好以后被人改过的，留给他，不收。
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { userHome } from './home'
import type { Trouble } from './issues'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
import { forLog, zhOnly } from './text'
export const SKILL = 'orca-dingtalk'
const WIN = process.platform === 'win32', FILE = 'SKILL.md'
/** 0.3.1 和以前复制出去的，只有一个 SKILL.md，靠里面这一句认。旧版写下的记号，照原样认，不跟界面语言走。 */
export const MARK = zhOnly('<!-- 由钉钉插件放在这里，会自动换新，请不要改 -->')
/** 复制出去的那份里放的清单：编号用来认是不是自己放的，文件名用来定收走时删哪些。 */
const LIST = '.orca-dingtalk-copy.json'
const code = (e: unknown): string => (e as NodeJS.ErrnoException)?.code ?? ''
/** 各家智能体共用的技能文件夹，和 dws 装技能的地方一样。没有 .claude 的电脑不替它建。 */
export const places = (): string[] => { const h = userHome(); return [path.join(h, '.agents', 'skills'), ...(existsSync(path.join(h, '.claude')) ? [path.join(h, '.claude', 'skills')] : [])] }
const real = (p: string): string => { try { return realpathSync(p) } catch { return path.resolve(p) } } // 还没建好的，照写的位置算
/** 是不是同一个位置。Windows 上读回来的可能多一个前缀、末尾多一个斜杠，大小写也不一定一样。 */
export function same(a: string, b: string, win = WIN): boolean {
  const p = win ? path.win32 : path, tidy = (s: string): string => { const x = p.resolve(win ? s.replace(/^\\\\\?\\/, '') : s); return win ? x.toLowerCase() : x }
  return tidy(a) === tidy(b)
}
/** 一个文件夹里每个文件的大小、改动时间、内容的校验值：用来认后来有没有被人改过。 */
export type Stamps = Record<string, [number, number, string]>
const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('base64')
const filesIn = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => !f.isDirectory()).map((f) => path.relative(dir, path.join(f.parentPath, f.name))).filter((f) => f !== LIST)
export const stampsOf = (dir: string): Stamps => Object.fromEntries(filesIn(dir).map((f) => { const p = path.join(dir, f), s = statSync(p); return [f, [s.size, s.mtimeMs, sha(p)]] }))
/** 被人改过没有。先看大小和时间，不一样才去算内容，停的时候要快。extra：多出来的文件也算改过。 */
export function edited(dir: string, was: Stamps, extra: boolean): boolean {
  if (extra && filesIn(dir).some((f) => !Object.hasOwn(was, f))) return true
  return Object.entries(was).some(([f, [size, at, sum]]) => { try { const p = path.join(dir, f), s = statSync(p); return s.size !== size || (s.mtimeMs !== at && sha(p) !== sum) } catch (e) { if (code(e) === 'ENOENT') return true; throw e } })
}
type Found = { kind: 'none' } | { kind: 'link'; to: string } | { kind: 'copy'; id: string; files: string[]; sums: Stamps | null } | { kind: 'old' } | { kind: 'other' }
/** 那个位置上现在是什么。断掉的链接也算链接。old 是 0.3.1 和以前复制的。 */
function look(at: string): Found {
  let s; try { s = lstatSync(at) } catch (e) { if (code(e) === 'ENOENT') return { kind: 'none' }; throw e }
  if (s.isSymbolicLink()) return { kind: 'link', to: path.resolve(path.dirname(at), readlinkSync(at)) }
  if (!s.isDirectory()) return { kind: 'other' }
  if (existsSync(path.join(at, LIST))) { try { const x = JSON.parse(readFileSync(path.join(at, LIST), 'utf8')) as { id?: unknown; files?: unknown; sums?: Stamps }; if (typeof x.id === 'string' && Array.isArray(x.files)) return { kind: 'copy', id: x.id, files: x.files.map(String), sums: x.sums ?? null } } catch (e) { if (!(e instanceof SyntaxError)) throw e } return { kind: 'other' } }
  const f = path.join(at, FILE); return existsSync(f) && readFileSync(f, 'utf8').includes(MARK) ? { kind: 'old' } : { kind: 'other' }
}
/** 删掉复制出去的那几个文件，再删空了的文件夹。不整个删：里面有别人放的就留着，返回 false。 */
function takeCopy(at: string, files: string[]): boolean {
  const all = files.filter((f) => !path.isAbsolute(f) && !f.split(/[\\/]/).includes('..')), dirs = new Set(['.']); let empty = true
  for (const f of all) { rmSync(path.join(at, f), { force: true }); for (let d = path.dirname(f); d !== '.'; d = path.dirname(d)) dirs.add(d) }
  rmSync(path.join(at, LIST), { force: true }) // 清单最后删：半路停下的话，下次还认得
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) try { rmdirSync(path.join(at, d)) } catch (e) { if (code(e) === 'ENOENT') continue; if (!['ENOTEMPTY', 'EEXIST'].includes(code(e))) throw e; empty = false }
  return empty
}
/** 要放的一个技能：叫什么、源文件夹在哪；was 是源文件原来的样子，没给就用头一次见到的。 */
export type Item = { name: string; src: string; was?: Stamps }
type Out = { what: string; was: Stamps | null }
export type Skill = ReturnType<typeof createSkill>
/** 都是同步的文件操作：停的时候 Orca 最多等两秒。 */
export function createSkill(o: { log: Pick<Log, 'say'>; /** 链接的办法，测试时换掉。 */ link?: (src: string, at: string) => void }) {
  const { log } = o, link = o.link ?? ((from, at) => symlinkSync(from, at, WIN ? 'junction' : 'dir')) // Windows 上用目录联接，不用管理员权限
  /** 这一次放出去的：位置 → 放的是什么。链接记指向哪里，复制的记编号。 */
  const out = new Map<string, Out>(), said = new Set<string>(), first = new Map<string, Stamps>(), plugin = new Map<string, string>(); let record = '', over = false, taken: string[] = [], bad: { path: string; why: string }[] = [], missing: string[] = []
  /** what 只写进日志。 */
  const once = (what: string): void => { if (!said.has(what)) { said.add(what); log.say(what) } } // 每次检查都会来一遍，同一句只说一次
  const notes = (): Record<string, string> => { try { return JSON.parse(readFileSync(record, 'utf8')) as Record<string, string> } catch (e) { if (code(e) !== 'ENOENT') once(forLog(`技能的记录读不出来：${record}，${explain(e)}`)); return {} } }
  /** 记下在哪里放了什么。插件被强行结束后，下次靠它认出是自己放的。 */
  const save = (all: Record<string, string>): void => { if (Object.keys(all).length) writePrivate(record, JSON.stringify(all)); else rmSync(record, { force: true }) }
  /** 源文件在插件里的，那个插件的清单。更新时整个插件原地换掉，源文件跟着变，那不是有人改过。 */
  const manifest = (src: string): string => { try { return readFileSync(path.join(src, '../../orca-plugin.json'), 'utf8') } catch (e) { if (code(e) !== 'ENOENT') once(forLog(`插件的清单读不出来：${src}，${explain(e)}`)); return '' } }
  const updated = (src: string): boolean => { const was = plugin.get(src); if (!was || manifest(src) === was) return false; once(forLog(`插件换过版本了，技能照样收：${src}`)); return true }
  /** 收走一处。返回 false 是里面有别人的东西，留下了。 */
  function take(at: string, now: Found, was: Stamps | null): boolean {
    if (now.kind === 'link') {
      if (!was || !existsSync(now.to) || !edited(now.to, was, true) || updated(now.to)) { unlinkSync(at); return true }
      const tmp = `${at}.${process.pid}.tmp`; try { cpSync(now.to, tmp, { recursive: true }); unlinkSync(at); renameSync(tmp, at) } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e }
      log.say(`技能被人改过，不收，留成一份真的文件夹：${at}`); return false
    }
    if (now.kind === 'copy' && now.sums && edited(at, now.sums, false)) { log.say(`技能被人改过，不收：${at}`); return false }
    if (takeCopy(at, now.kind === 'copy' ? now.files : [FILE])) return true; log.say(`技能收走了，但里面有别人放的文件，文件夹留着：${at}`); return false
  }
  function put(at: string, it: Item, all: Record<string, string>): boolean {
    const was = it.was ?? first.get(it.src)!
    try { link(it.src, at); out.set(at, { what: it.src, was }); return true } catch (e) { if (code(e) === 'EEXIST') throw e; once(forLog(`技能链接不成，改成复制：${at}，${explain(e)}`)) }
    const id = `copy:${randomBytes(8).toString('hex')}`, files = Object.keys(was); all[at] = id; save(all); mkdirSync(at)
    try { writeFileSync(path.join(at, LIST), JSON.stringify({ id, files, sums: was })); for (const f of files) { mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); copyFileSync(path.join(it.src, f), path.join(at, f)) } } catch (e) { takeCopy(at, files); throw e } // 只放了一半的不留
    out.set(at, { what: id, was }); return false
  }
  /** 插件自己的那个，每处说一句；别的只说几个。 */
  const tell = (what: string, ats: string[]): void => { for (const at of ats.filter((x) => path.basename(x) === SKILL)) log.say(`${what}：${at}`); const rest = ats.filter((x) => path.basename(x) !== SKILL); if (rest.length) log.say(`${what}：${rest.length} 处，${[...new Set(rest.map((x) => path.dirname(x)))].join('、')} 里的 ${[...new Set(rest.map((x) => path.basename(x)))].join('、')}`) }
  return {
    /** 告诉它一个源文件夹原来的样子：上次被强行结束的，这次才认得出有没有被人改过。 */
    know(src: string, was: Stamps): void { first.set(src, was) },
    /** 弄成只放着 items 这几个。已经放好的不动；自己放过、现在不要的收走；上次没收走的、旧版放的，也收走或者换成这一版。file 是记录，legacy 是 0.3.1 和以前自己写源文件的文件夹。 */
    settle(file: string, legacy: string, items: Item[]): void {
      if (over) return; record = file; taken = []; bad = []; missing = []
      const old = path.join(legacy, SKILL), known = notes(), want = new Map<string, Item>(), dirs = new Map(places().reverse().map((d) => [real(d), d])), spot = (at: string): string => path.join(real(path.dirname(at)), path.basename(at)) // 两处其实是同一个文件夹的，只放一次，用前面那个
      for (const it of items) { if (!existsSync(path.join(it.src, FILE))) { missing.push(it.name); once(forLog(`没有技能的源文件，没有放：${it.src}`)); continue } if (!it.was && !first.has(it.src)) first.set(it.src, stampsOf(it.src)); if (!plugin.has(it.src)) plugin.set(it.src, manifest(it.src)); for (const d of [...dirs.values()].reverse()) want.set(path.join(d, it.name), it) }
      const spots = new Set([...want.keys()].map(spot)), todo: string[] = [], gone: string[] = [], links: string[] = [], copies: string[] = [], fail = (at: string, e: unknown): void => { bad.push({ path: at, why: explain(e) }); log.say(`技能没弄好：${at}，${explain(e)}`) }
      for (const at of new Set([...want.keys(), ...Object.keys(known), ...places().map((d) => path.join(d, SKILL))])) try {
        const it = want.get(at), was = known[at], mine = out.get(at); if (!it && spots.has(spot(at))) { delete known[at]; out.delete(at); continue }
        const now = look(at)
        if (it && ((now.kind === 'link' && same(now.to, it.src)) || (now.kind === 'copy' && now.id === mine?.what))) { const what = now.kind === 'link' ? it.src : now.id; known[at] = what; if (!mine) { out.set(at, { what, was: it.was ?? first.get(it.src) ?? null }); log.say(`技能本来就在：${at}`) } continue }
        if (now.kind === 'none') { delete known[at]; out.delete(at); if (it) todo.push(at); continue }
        const own = now.kind === 'link' ? same(now.to, old) || (!!was && same(now.to, was)) : now.kind === 'copy' ? now.id === was : now.kind === 'old' && path.basename(at) === SKILL
        if (own && take(at, now, mine?.was ?? (now.kind === 'link' ? first.get(now.to) : undefined) ?? null)) { gone.push(at); if (it) todo.push(at) } else if (it) { taken.push(at); once(forLog(`${at} 已经有别的同名技能，不是插件放的，不动它${now.kind === 'link' ? `。它指向 ${now.to}` : ''}`)) } else if (was && !own) log.say(`技能已经被换掉，不动它：${at}`)
        delete known[at]; out.delete(at)
      } catch (e) { fail(at, e) }
      for (const at of todo) known[at] = want.get(at)!.src
      if (gone.length) tell(forLog('收走原来放的技能'), gone)
      try { save(known) } catch (e) { fail(record, e); return } // 先记再放：放完没来得及记就断了的话，下次认不出来
      if (todo.length) said.clear()
      for (const at of todo) try { mkdirSync(path.dirname(at), { recursive: true }); (put(at, want.get(at)!, known) ? links : copies).push(at) } catch (e) { fail(at, e) }
      if (links.length) tell(forLog('技能放好了，是链接'), links); if (copies.length) tell(forLog('技能放好了，是复制的'), copies)
      if (bad.length || taken.some((at) => path.basename(at) === SKILL)) return // 旧的源文件可能还有人指着
      try { const f = path.join(old, FILE); if (!existsSync(f) || !readFileSync(f, 'utf8').includes(MARK)) return; takeCopy(old, [FILE]); if (existsSync(legacy) && !readdirSync(legacy).length) rmdirSync(legacy); log.say(`旧版自己写的技能源文件删掉了：${f}`) } catch (e) { log.say(`旧版的技能源文件没删成：${old}，${explain(e)}`) }
    },
    /** 收走，以后也不再放。插件要停的时候最先做。每一处单独做，一处不成不影响别处，也不抛错。 */
    drop(): void {
      over = true; if (!out.size) return; const known = notes(), gone: string[] = []
      for (const [at, { what, was }] of out) try {
        const now = look(at), own = (now.kind === 'link' && same(now.to, what)) || (now.kind === 'copy' && now.id === what) // 再看一眼：新版可能已经先放好了，那就不是自己的
        if (now.kind === 'none') log.say(`技能已经不在了：${at}`); else if (!own) log.say(`技能已经被换掉，不动它：${at}`); else if (take(at, now, was)) gone.push(at)
        if ((own || now.kind === 'none') && known[at] === what) delete known[at]
      } catch (e) { log.say(`技能没收走：${at}，${explain(e)}`) }
      out.clear(); if (gone.length) tell(forLog('技能收走了'), gone); try { save(known) } catch (e) { log.say(`技能的记录没改成：${record}，${explain(e)}`) }
    },
    /** 现在怎样：放好了几处；哪几处有别的同名技能，没动；哪几处没弄成，为什么；哪几个少了源文件。 */
    now: () => ({ placed: [...out.keys()], taken, bad, missing })
  }
}
