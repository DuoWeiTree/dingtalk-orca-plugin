// 配置文件 config.json 的读和写。核心是「绑定」：一个钉钉机器人对一个 Orca bot，可以有多个。密钥不在这里。
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { ACCESS_DEFAULTS, DEFAULTS, FIELDS, FILES, isOption, optionProblem, type Files, type Options } from './fields'
import { explain } from './log'

export type Person = { staffId: string; name: string }
export type Binding = {
  id: string // 插件自己起的，只用来对上这个绑定的密钥
  source: 'robot' // 消息从哪来。以后加 employee（数字员工）、personal（本人事件）
  robot: { clientId: string; name?: string; corpId?: string } | null // name 是钉钉里的机器人名字，corpId 是它在哪家公司，扫码建的才有；0.4.2 和以前没存 corpId
  bot: { id: string; name: string } | null
  /** sure：核对过，是用这台电脑的人。0.3.3 和以前把扫码的人直接当主人，那时记的没有这一项，要再核对一次。 */
  owner: (Person & { boundAt: string; sure?: true }) | null
  access: { files: Files; list: Person[] } // list 只管谁可以让它发文件
}
export type Config = { bindings: Binding[]; options: Options }
type Raw = Record<string, unknown>
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const SHAPES = { robot: ['clientId'], bot: ['id', 'name'], owner: ['staffId', 'name', 'boundAt'] } as const
const LOOKS_SECRET = /secret|password|token/i
export const newBinding = (id: string = randomBytes(4).toString('hex')): Binding => ({ id, source: 'robot', robot: null, bot: null, owner: null, access: { ...ACCESS_DEFAULTS, list: [] } })
export const emptyConfig = (): Config => ({ bindings: [], options: { ...DEFAULTS } })

function readBinding(raw: Raw, id: string, at: string, problems: string[]): Binding {
  const b = newBinding(id)
  for (const [k, keys] of Object.entries(SHAPES)) {
    const v = raw[k]; if (v === undefined || v === null) continue
    const miss = keys.filter((x) => !isObj(v) || !text(v[x]))
    if (miss.length) problems.push(`${at}.${k} 里缺：${miss.join('、')}。当作没设置`)
    else Object.assign(b, { [k]: Object.fromEntries(keys.map((x) => [x, String((v as Raw)[x]).trim()])) })
  }
  if (b.robot && isObj(raw.robot) && text(raw.robot.name)) b.robot.name = raw.robot.name.trim()
  if (b.robot && isObj(raw.robot) && text(raw.robot.corpId)) b.robot.corpId = raw.robot.corpId.trim()
  if (b.owner && isObj(raw.owner) && raw.owner.sure === true) b.owner.sure = true
  const a = raw.access ?? {}, bad = (k: string, why: string) => problems.push(`${at}.access${k}：${why}`)
  if (!isObj(a)) bad('', '应该是一对大括号。先用默认值')
  else {
    // 写错了退回最窄的，不能因为写错字就放开
    if (a.files !== undefined) { if (typeof a.files === 'string' && Object.hasOwn(FILES, a.files)) b.access.files = a.files as Files; else { b.access.files = 'owner'; bad('.files', `只能是 ${Object.keys(FILES).join('、')}。先当作只有主人`) } }
    if (a.list !== undefined) {
      if (!Array.isArray(a.list)) bad('.list', '应该是一对方括号。先当作空名单')
      else a.list.forEach((p, i) => { if (isObj(p) && text(p.staffId) && text(p.name)) b.access.list.push({ staffId: p.staffId.trim(), name: p.name.trim() }); else bad(`.list 第 ${i + 1} 人`, '缺 staffId 或 name，没有算进去') })
    }
  }
  if (raw.source !== undefined && raw.source !== 'robot') problems.push(`${at}.source：这一版只认 robot`)
  return b
}
/** problems 不空时，面板要逐条说出来；broken 表示整个文件读不了，这时不许覆盖它。 */
export type Loaded = { config: Config; problems: string[]; broken: boolean; raw: Raw }
export function readConfig(file: string): Loaded {
  const config = emptyConfig(), problems: string[] = []
  if (!existsSync(file)) return { config, problems, broken: false, raw: {} }
  const broken = (why: string): Loaded => ({ config, problems: [why], broken: true, raw: {} })
  let raw: unknown
  try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { return broken(e instanceof SyntaxError ? '不是正确的 JSON 格式' : `读不了：${explain(e)}`) } // 语法错误的原文会带出文件内容，不照抄
  if (!isObj(raw)) return broken('最外层应该是一对大括号')
  if (raw.version !== undefined && raw.version !== 1) return broken(`version 是 ${JSON.stringify(raw.version)}，这个插件只认 1（可能是更新的插件写的）`)
  if (raw.bindings !== undefined && !Array.isArray(raw.bindings)) return broken('bindings 应该是一对方括号')
  const walk = (o: object, at: string): void => { for (const [k, v] of Object.entries(o)) { if (LOOKS_SECRET.test(k)) problems.push(`${at}${k}：密钥不该写在这个文件里。请删掉，并去钉钉后台换一个新的`); else if (typeof v === 'object' && v) walk(v, `${at}${k}.`) } }
  walk(raw, '')
  ;((raw.bindings ?? []) as unknown[]).forEach((r, i) => {
    const at = `第 ${i + 1} 个绑定`
    if (!isObj(r) || !text(r.id) || !/^[\w-]{1,40}$/.test(r.id)) { problems.push(`${at}：缺 id，没有用它`); return }
    if (config.bindings.some((b) => b.id === r.id)) { problems.push(`${at}：id 和前面的重复，没有用它`); return }
    const b = readBinding(r, r.id, at, problems)
    // 同一个机器人连两次，钉钉会把消息随机分给其中一边
    if (b.robot && config.bindings.some((x) => x.robot?.clientId === b.robot!.clientId)) { problems.push(`${at}：这个机器人前面已经绑过了，没有用它`); return }
    config.bindings.push(b)
  })
  if (raw.options !== undefined && !isObj(raw.options)) problems.push('options 应该是一对大括号。先用默认值')
  else for (const [k, v] of Object.entries(raw.options ?? {})) {
    if (!isOption(k)) { problems.push(`options.${k}：不认识这一项，没有用它`); continue }
    const why = optionProblem(k, v)
    if (why) problems.push(`options.${k}（${FIELDS[k].label}）：${why}。先用默认值`); else Object.assign(config.options, { [k]: v })
  }
  for (const k of Object.keys(raw)) if (!['version', 'bindings', 'options'].includes(k) && !LOOKS_SECRET.test(k)) problems.push(`${k}：不认识这一项，没有用它`)
  return { config, problems, broken: false, raw }
}
function change(file: string, edit: (raw: Raw) => Raw): void {
  const now = readConfig(file)
  if (now.broken) throw new Error(`配置文件有问题，没有改动它：${now.problems.join('；')}`)
  const tmp = `${file}.${process.pid}.tmp` // 先写临时文件再换名，写到一半断电也不会坏
  try { writeFileSync(tmp, JSON.stringify({ version: 1, ...edit(now.raw) }, null, 2) + '\n', { mode: 0o600 }); renameSync(tmp, file) } catch (e) { rmSync(tmp, { force: true }); throw e }
}
/** 只改这一个绑定里给出的几项，别的绑定和看不懂的项原样保留。没有这个绑定就加上。给 null 就是去掉那一项。 */
export function changeBinding(file: string, id: string, patch: Partial<Omit<Binding, 'id' | 'access'>> & { access?: Partial<Binding['access']> }): void {
  change(file, (raw) => {
    const all = [...((raw.bindings ?? []) as Raw[])], at = all.findIndex((b) => isObj(b) && b.id === id), old = at < 0 ? { id, source: 'robot' } : all[at]!
    const next: Raw = { ...old, ...patch, ...(patch.access && { access: { ...(isObj(old.access) ? old.access : {}), ...patch.access } }) }
    for (const k of Object.keys(next)) if (next[k] === null) delete next[k]
    if (at < 0) all.push(next); else all[at] = next
    return { ...raw, bindings: all }
  })
}
export function removeBinding(file: string, id: string): void {
  change(file, (raw) => ({ ...raw, bindings: ((raw.bindings ?? []) as Raw[]).filter((b) => !(isObj(b) && b.id === id)) }))
}
/** 给 undefined 就是恢复默认。 */
export function changeOptions(file: string, patch: Partial<Record<keyof Options, unknown>>): void {
  change(file, (raw) => ({ ...raw, options: Object.fromEntries(Object.entries({ ...(isObj(raw.options) ? raw.options : {}), ...patch }).filter(([, v]) => v !== undefined)) }))
}
/** 0.4.2 和以前，由插件定「谁可以找它」，留下这几项。现在不用了。 */
const OLD_WHO = { owner: '只有主人', list: '主人和名单里的人', everyone: '所有人' } as const, OLD_KEYS = ['who', 'outside', 'reply'] as const
/** 还留着老几项的绑定。was 是原来管着的范围；原来就是所有人的，或者只剩别的几项的，是空的。写错字的，老版本当作只有主人。 */
export function oldAccess(raw: Raw): { id: string; was: string }[] {
  return (Array.isArray(raw.bindings) ? raw.bindings : []).flatMap((b: unknown) => {
    if (!isObj(b) || !text(b.id)) return []; const a = isObj(b.access) ? b.access : {}; if (!('confirmed' in b) && !OLD_KEYS.some((k) => k in a)) return []
    return [{ id: b.id, was: a.who === undefined || a.who === 'everyone' ? '' : a.who === 'list' ? OLD_WHO.list : OLD_WHO.owner }]
  })
}
/** 去掉老几项，别的原样保留。 */
export function dropOldAccess(file: string): void {
  change(file, (raw) => ({ ...raw, bindings: ((raw.bindings ?? []) as unknown[]).map((b) => {
    if (!isObj(b)) return b; const { confirmed: _, ...next } = b; if (isObj(b.access)) next.access = Object.fromEntries(Object.entries(b.access).filter(([k]) => !(OLD_KEYS as readonly string[]).includes(k))); return next
  }) }))
}
