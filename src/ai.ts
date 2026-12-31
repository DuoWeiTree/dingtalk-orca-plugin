// 给 AI 的技能：一个开关管两批。一批是插件自带的 orca-dingtalk，告诉 AI 怎么用这个插件；一批是 dws 自带的、dingtalk- 开头的，告诉 AI 怎么用 dws。
// 默认不装，人点了「安装」才放；点「移除」、插件停下，都收走自己放的。选了什么记在 ai-skill.json。
// dws 自己的安装命令会盖掉同名的、还会往别的地方写，所以让它写到插件自己的文件夹里，再由插件只补没有的。
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { DWS_SKILLS, failure, how, reason, runDws } from './dws'
import { homeEnv, type Home } from './home'
import type { Trouble } from './issues'
import { explain, shownError, type Log } from './log'
import { createSkill, edited, places, SKILL, stampsOf, type Item, type Stamps } from './skill'
import { writePrivate } from './store/files'
import { forLog, list, m, semi, Told, type Msg, type Text } from './text'
/** 界面上看到的。on 是选了装；asked 是有没有选过；busy 是正在弄；where 是会放到哪几个文件夹、各放哪些；kept 是已经有同名的、没动的；bad 是没弄成的和原因（系统的原话照原样，插件自己的说法跟着界面语言）；noDws 是还没有 dws，那一批先没装。 */
export type AiView = { on: boolean; asked: boolean; busy: boolean; where: { dir: string; names: string[] }[]; kept: string[]; bad: Bad[]; noDws: boolean }
type Bad = { path: string; why: Text }
/** 一个错误给人看的原因：插件自己说的那几句跟着界面语言，别的照日志里那样说全。 */
const shown = (e: unknown): Text => (e instanceof Told ? e.told : shownError(e))
const each = (x: Bad): Msg => m('ai.at', { path: x.path, why: x.why })
export const NO_AI: AiView = { on: false, asked: true, busy: false, where: [], kept: [], bad: [], noDws: false }
type Store = { from: string; names: Record<string, Stamps> }
const PREFIX = 'dingtalk-', INDEX = 'index.json'
export function createAi(o: { log: Log; /** 插件里 orca-dingtalk 的源文件夹。 */ src: string; cli: () => string | null; changed: () => void; link?: (src: string, at: string) => void }) {
  const { log } = o, skill = createSkill({ log, ...(o.link && { link: o.link }) }), own: Item = { name: SKILL, src: o.src }
  let home: Home | null = null, over = false, busy = false, choice: boolean | null = null, odd = '', wrong: Bad | null = null, noDws = false, names = DWS_SKILLS, line: Promise<unknown> = Promise.resolve()
  /** 选了什么。没有文件就是没选过；读不懂也按没装，但要说出来。 */
  function read(file: string): boolean | null {
    let why = '', v: boolean | null = null
    try { const x = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { install?: unknown } | null; if (typeof x?.install === 'boolean') v = x.install; else why = forLog('里面没有写 install 是 true 还是 false') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') why = explain(e) }
    if (why && why !== odd) log.say(`AI 技能装不装读不出来，按没装处理：${file}，${why}`); odd = why; return v
  }
  /** 把 dws 自带的技能拿出来，放在插件自己的文件夹里。拿过、dws 没换、也没被人改过的，直接用。clear：换之前先把放出去的收走。 */
  async function fromDws(cli: string, dir: string, clear: () => void): Promise<Item[]> {
    const real = realpathSync(cli), s = statSync(real), from = `${real}|${s.size}|${s.mtimeMs}`, items = (x: Store): Item[] => Object.entries(x.names).map(([name, was]) => ({ name, src: path.join(dir, name), was }))
    try { const x = JSON.parse(readFileSync(path.join(dir, INDEX), 'utf8')) as Store; if (x.from === from && Object.entries(x.names).every(([n, was]) => existsSync(path.join(dir, n)) && !edited(path.join(dir, n), was, true))) return items(x); log.say(`dws 的技能要重新拿一次：${x.from === from ? '有被改过或者少了的' : 'dws 换过了'}`) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log.say('dws 的技能记录读不出来，重新拿一次') }
    const tmp = `${dir}.new`, h = path.join(tmp, 'home'), args = ['skill', 'setup', '--yes', '--target', 'agents']
    try {
      rmSync(tmp, { recursive: true, force: true }); mkdirSync(h, { recursive: true, mode: 0o700 })
      const r = await runDws(cli, args, 60000, undefined, h, { ...homeEnv(h), DWS_CONFIG_DIR: path.join(h, '.dws') }).done, got = path.join(h, '.agents', 'skills'), found = existsSync(got) ? readdirSync(got).filter((n) => n.startsWith(PREFIX) && existsSync(path.join(got, n, 'SKILL.md'))).sort() : []
      log.say(`从 dws 拿技能${r.code === 0 && found.length ? '成功' : '失败'}：${how(cli, args, r)}，拿到 ${found.length} 个${r.code === 0 ? '' : `，它说：${reason(r)}`}`); if (r.code !== 0) throw failure(r); if (!found.length) throw new Told(m('ai.noSkills'))
      if (over) return []
      clear(); const out = path.join(tmp, 'out'); mkdirSync(out); for (const n of found) renameSync(path.join(got, n), path.join(out, n))
      for (const f of [out, ...readdirSync(out, { recursive: true, encoding: 'utf8' }).map((n) => path.join(out, n))]) chmodSync(f, statSync(f).mode & 0o700) // 和这个文件夹里别的东西一样，只有本人能读
      const x: Store = { from, names: Object.fromEntries(found.map((n) => [n, stampsOf(path.join(out, n))])) }; writePrivate(path.join(out, INDEX), JSON.stringify(x)); rmSync(dir, { recursive: true, force: true }); renameSync(out, dir); return items(x)
    } finally { try { rmSync(tmp, { recursive: true, force: true }) } catch (e) { log.say(`拿技能用的临时文件夹没删掉：${tmp}，${explain(e)}`) } }
  }
  /** 照记着的来。先放插件自己的，马上就好；dws 的要叫它一次，排在后面。 */
  async function settle(): Promise<void> {
    if (over || !home) return; const h = home, put = (items: Item[]): void => skill.settle(h.placed, h.skill, items); wrong = null; noDws = false; choice = read(h.ai)
    try { for (const [n, was] of Object.entries((JSON.parse(readFileSync(path.join(h.dwsSkills, INDEX), 'utf8')) as Store).names)) skill.know(path.join(h.dwsSkills, n), was) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log.say(`dws 的技能记录读不出来：${explain(e)}`) }
    if (choice !== true) { put([]); if (existsSync(h.dwsSkills)) rmSync(h.dwsSkills, { recursive: true, force: true }); return }
    const cli = o.cli(); if (!cli) { noDws = true; put([own]); return }
    if (!skill.now().placed.length) put([own]); let more: Item[] = []
    try { more = await fromDws(cli, h.dwsSkills, () => put([own])); if (more.length) names = more.map((x) => x.name) } catch (e) { wrong = { path: `${PREFIX}*`, why: shown(e) }; log.say(`dws 的技能没拿出来：${explain(e)}`) }
    if (!over) put([own, ...more])
  }
  const sync = (): Promise<void> => { const p = line.then(async () => { busy = true; o.changed(); try { await settle() } catch (e) { wrong = { path: home?.root ?? '', why: shown(e) }; log.say(`AI 技能没弄好：${explain(e)}`) } finally { busy = false; o.changed() } }); line = p; return p }
  const failed = (): Bad[] => { const n = skill.now(); return [...n.bad, ...n.missing.map((x) => ({ path: x, why: m('ai.missing') })), ...(wrong ? [wrong] : [])] }
  return {
    /** 启动和每次检查都来一遍，不用等它。 */
    open(h: Home): Promise<void> { home = h; return sync() }, sync,
    /** 装，或者移除。先记下选了什么再动手。都弄成了返回空的；有没弄成的，返回给人看的是哪几处、为什么。 */
    async set(install: boolean): Promise<Text> {
      if (!home) throw new Told(m('ai.noHome')); writePrivate(home.ai, JSON.stringify({ install })); log.say(`AI 技能：人选了${install ? '安装' : '不装'}`); await sync(); const bad = failed(); return bad.length ? semi(bad.map(each)) : ''
    },
    /** 全部删掉时：收走，也忘掉选过什么。 */
    async forget(): Promise<void> { if (!home) return; rmSync(home.ai, { force: true }); await sync(); const bad = failed(); if (bad.length) throw new Told(list(bad.map((x) => x.path))) },
    /** bot 会去看的每个地方都有 orca-dingtalk 才算，不管是谁放的。 */
    has: (): boolean => places().every((d) => existsSync(path.join(d, SKILL, 'SKILL.md'))),
    view(): AiView { const n = skill.now(), where = [...new Set(places())].map((dir) => ({ dir, names: [SKILL, ...names] })); return { on: choice === true, asked: choice !== null || !home, busy, where, kept: choice ? n.taken : [], bad: failed(), noDws } },
    troubles(): Trouble[] {
      const n = skill.now(), bad = failed(), own = n.taken.some((x) => path.basename(x) === SKILL)
      return [...(own ? [m('ai.taken', { name: SKILL })] : []), ...(odd ? [m('ai.choiceUnreadable')] : []), ...(bad.length ? [semi([...bad.slice(0, 2).map(each), ...(bad.length > 2 ? [m('ai.total', { n: bad.length })] : [])])] : [])].map((msg, i) => ({ key: `skill${i || ''}`, source: m('ai.source'), level: 'warning', badge: m('ai.badge'), msg, act: 'retry', botId: '', id: '' }))
    },
    stop(): void { over = true; skill.drop() }
  }
}
