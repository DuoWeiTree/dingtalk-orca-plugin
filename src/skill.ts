// 给 agent 的技能 orca-dingtalk：告诉它怎么用这个插件。内容在插件的 skills/ 里，不随模式变。
// 插件在运行就放在共用的技能文件夹里，停了就收走（停用、更新、卸载、退出 Orca 都会先停）。只管叫 orca-dingtalk 的那一个，认得出是自己放的才动。
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { userHome } from './home'
import type { Trouble } from './issues'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
export const SKILL = 'orca-dingtalk'
const WIN = process.platform === 'win32', FILE = 'SKILL.md'
/** 0.3.1 和以前复制出去的，只有一个 SKILL.md，靠里面这一句认。 */
export const MARK = '<!-- 由钉钉插件放在这里，会自动换新，请不要改 -->'
/** 复制出去的那份里放的清单：编号用来认是不是自己放的，文件名用来定收走时删哪些。 */
const LIST = '.orca-dingtalk-copy.json'
const code = (e: unknown): string => (e as NodeJS.ErrnoException)?.code ?? ''
/** 各家智能体共用的技能文件夹，和 dws 装技能的地方一样。没有 .claude 的电脑不替它建。 */
const places = (): string[] => { const h = userHome(); return [path.join(h, '.agents', 'skills'), ...(existsSync(path.join(h, '.claude')) ? [path.join(h, '.claude', 'skills')] : [])] }
const real = (p: string): string => { try { return realpathSync(p) } catch { return path.resolve(p) } } // 还没建好的，照写的位置算
/** 是不是同一个位置。Windows 上读回来的可能多一个前缀、末尾多一个斜杠，大小写也不一定一样。 */
export function same(a: string, b: string, win = WIN): boolean {
  const p = win ? path.win32 : path, tidy = (s: string): string => { const x = p.resolve(win ? s.replace(/^\\\\\?\\/, '') : s); return win ? x.toLowerCase() : x }
  return tidy(a) === tidy(b)
}
type Found = { kind: 'none' } | { kind: 'link'; to: string } | { kind: 'copy'; id: string; files: string[] } | { kind: 'old' } | { kind: 'other' }
/** 那个位置上现在是什么。断掉的链接也算链接。old 是 0.3.1 和以前复制的。 */
function look(at: string): Found {
  let s; try { s = lstatSync(at) } catch (e) { if (code(e) === 'ENOENT') return { kind: 'none' }; throw e }
  if (s.isSymbolicLink()) return { kind: 'link', to: path.resolve(path.dirname(at), readlinkSync(at)) }
  if (!s.isDirectory()) return { kind: 'other' }
  if (existsSync(path.join(at, LIST))) { try { const x = JSON.parse(readFileSync(path.join(at, LIST), 'utf8')) as { id?: unknown; files?: unknown }; if (typeof x.id === 'string' && Array.isArray(x.files)) return { kind: 'copy', id: x.id, files: x.files.map(String) } } catch (e) { if (!(e instanceof SyntaxError)) throw e } return { kind: 'other' } }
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
export type Skill = ReturnType<typeof createSkill>
/** src：插件里的源文件夹。都是同步的文件操作：停的时候 Orca 最多等两秒。 */
export function createSkill(o: { log: Log; src: string; /** 链接的办法，测试时换掉。 */ link?: (src: string, at: string) => void }) {
  const { log, src } = o, link = o.link ?? ((from, at) => symlinkSync(from, at, WIN ? 'junction' : 'dir')) // Windows 上用目录联接，不用管理员权限
  /** 这一次放出去的：位置 → 放的是什么。链接记指向哪里，复制的记编号。 */
  const out = new Map<string, string>(), said = new Set<string>(); let record = '', taken = false, missing = false, over = false
  const once = (what: string): void => { if (!said.has(what)) { said.add(what); log.say(what) } } // 每次检查都会来一遍，同一句只说一次
  const notes = (): Record<string, string> => { try { return JSON.parse(readFileSync(record, 'utf8')) as Record<string, string> } catch (e) { if (code(e) !== 'ENOENT') once(`技能的记录读不出来：${record}，${explain(e)}`); return {} } }
  /** 记下在哪里放了什么。插件被强行结束后，下次靠它认出是自己放的。 */
  function note(at: string, what: string | null): void {
    const all = notes(); if (what === null) delete all[at]; else all[at] = what
    if (Object.keys(all).length) writePrivate(record, JSON.stringify(all)); else rmSync(record, { force: true })
  }
  function put(at: string): void {
    said.clear(); note(at, src) // 先记再放：放完没来得及记就断了的话，下次认不出来
    try { link(src, at); out.set(at, src); log.say(`技能放好了，是链接：${at} → ${src}`); return } catch (e) { if (code(e) === 'EEXIST') throw e; log.say(`技能链接不成，改成复制：${at}，${explain(e)}`) }
    const id = `copy:${randomBytes(8).toString('hex')}`, files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(src, path.join(f.parentPath, f.name)))
    note(at, id); mkdirSync(at)
    try { writeFileSync(path.join(at, LIST), JSON.stringify({ id, files })); for (const f of files) { mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); copyFileSync(path.join(src, f), path.join(at, f)) } } catch (e) { takeCopy(at, files); throw e } // 只放了一半的不留
    out.set(at, id); log.say(`技能放好了，是复制的：${at}`)
  }
  return {
    /** 放好。已经放好的不动；上次没收走的、旧版放的，换成这一版。file 是记录，legacy 是 0.3.1 和以前自己写源文件的文件夹。 */
    place(file: string, legacy: string): void {
      if (over) return; record = file; taken = false; missing = !existsSync(path.join(src, FILE))
      if (missing) { once(`插件里没有技能的源文件，没有放：${src}`); return }
      const old = path.join(legacy, SKILL), seen = new Set<string>(), known = notes(); let bad = 0
      for (const d of places()) {
        if (seen.has(real(d))) continue; seen.add(real(d)); const at = path.join(d, SKILL) // 两处其实是同一个文件夹的，只放一次
        try {
          const now = look(at), was = known[at]
          if ((now.kind === 'link' && same(now.to, src)) || (now.kind === 'copy' && now.id === out.get(at))) { const what = now.kind === 'link' ? src : now.id; if (was !== what) note(at, what); if (!out.has(at)) { out.set(at, what); log.say(`技能本来就在：${at}`) } continue }
          const own = now.kind === 'link' ? same(now.to, old) || (!!was && same(now.to, was)) : now.kind === 'copy' ? now.id === was : now.kind === 'old'
          if (now.kind !== 'none') {
            if (!own) { taken = true; bad++; once(`${at} 已经有别的同名技能，不是插件放的，不动它${now.kind === 'link' ? `。它指向 ${now.to}` : ''}`); continue }
            if (now.kind === 'link') unlinkSync(at); else if (!takeCopy(at, now.kind === 'copy' ? now.files : [FILE])) { taken = true; bad++; once(`${at} 里有别人放的文件，没有盖掉它`); continue }
            log.say(`收走上次留下的技能：${at}${now.kind === 'link' ? `，它指向 ${now.to}` : '，是复制的'}`)
          }
          mkdirSync(d, { recursive: true }); put(at)
        } catch (e) { bad++; log.say(`技能没放成：${at}，${explain(e)}`) }
      }
      if (bad) return // 旧的源文件可能还有人指着
      try { const f = path.join(old, FILE); if (!existsSync(f) || !readFileSync(f, 'utf8').includes(MARK)) return; takeCopy(old, [FILE]); if (existsSync(legacy) && !readdirSync(legacy).length) rmdirSync(legacy); log.say(`旧版自己写的技能源文件删掉了：${f}`) } catch (e) { log.say(`旧版的技能源文件没删成：${old}，${explain(e)}`) }
    },
    /** 收走，以后也不再放。插件要停的时候最先做。每一处单独做，一处不成不影响别处，也不抛错。 */
    drop(): void {
      over = true
      for (const [at, what] of out) try {
        const now = look(at), own = (now.kind === 'link' && same(now.to, what)) || (now.kind === 'copy' && now.id === what) // 再看一眼：新版可能已经先放好了，那就不是自己的
        if (now.kind === 'none') log.say(`技能已经不在了：${at}`); else if (!own) log.say(`技能已经被换掉，不动它：${at}`)
        else if (now.kind === 'link') { unlinkSync(at); log.say(`技能收走了：${at}`) } else if (now.kind === 'copy') log.say(takeCopy(at, now.files) ? `技能收走了：${at}` : `技能收走了，但里面有别人放的文件，文件夹留着：${at}`)
        if ((own || now.kind === 'none') && notes()[at] === what) note(at, null)
      } catch (e) { log.say(`技能没收走：${at}，${explain(e)}`) }
      out.clear()
    },
    /** 没放出去时，在「最近问题」里说一句。 */
    troubles: (): Trouble[] => [...(taken ? [`技能文件夹里已经有别的 ${SKILL}，没有盖掉它`] : []), ...(missing ? [`插件里少了 ${SKILL} 技能的文件，没有放出去`] : [])].map((msg) => ({ key: 'skill', source: '小技能', level: 'warning', badge: '没放成', msg, act: '', botId: '', id: '' }))
  }
}
