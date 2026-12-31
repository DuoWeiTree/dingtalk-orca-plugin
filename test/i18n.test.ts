// 界面语言的自动检查：中英两份的名字和参数一一对应；给人看的代码里没有写死的中文；代码里取的每一句都真的有。
// 日志不跟界面语言走，所以日志里的中文不算。认法：写在 log.say(…)、console.error(…) 里的，或者包在 forLog(…) 里的，是日志；
// 包在 zhOnly(…) 里的、正则里的，是照着认 dws 和钉钉的中文原话用的，也不算。别处出现中文，就是还没搬进 ui/i18n 的。
import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import en from '../src/ui/i18n/en.js'
import zh from '../src/ui/i18n/zh.js'
import { clock, inZh, langOf, lasted, localize, m, say, sent, list, setLang, lang, t, when } from '../src/ui/i18n/text.js'
import { pickLang } from '../src/lang'
const ROOT = process.cwd(), CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/
const KW = new Set(['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'void', 'throw', 'new', 'delete', 'yield', 'await'])
type Hit = { line: number; kind: 'str' | 'tpl' | 're'; text: string; callees: string[] }
/** 把一份代码里的字符串、模板、正则找出来，各自记下外面套着哪些函数。注释不算。 */
export function literals(src: string): Hit[] {
  const out: Hit[] = [], stack: { t: 'paren' | 'brace' | 'tpl' | 'expr'; callee?: string }[] = [], n = src.length; let i = 0, line = 1, last = '', word = ''
  const callee = (at: number): string => { let j = at - 1; while (j >= 0 && /\s/.test(src[j]!)) j--; const e = j + 1; while (j >= 0 && /[\w$.?!]/.test(src[j]!)) j--; return src.slice(j + 1, e) }
  const keep = (kind: Hit['kind'], text: string, at: number): void => { out.push({ line: at, kind, text, callees: stack.flatMap((f) => (f.t === 'paren' ? [f.callee ?? ''] : [])) }) }
  const closeTo = (t: 'paren' | 'brace'): void => { for (let k = stack.length - 1; k >= 0; k--) if (stack[k]!.t === t) { stack.splice(k); break } }
  const str = (q: string): void => { const at = line; let s = ''; i++; while (i < n && src[i] !== q) { if (src[i] === '\\') { s += src[i]! + (src[i + 1] ?? ''); i += 2; continue } if (src[i] === '\n') line++; s += src[i++] } i++; keep('str', s, at); last = 'str' }
  const tpl = (): void => { // 进来时停在 ` 上，或者停在表达式结尾的 } 上
    const at = line; let s = ''; i++
    while (i < n) {
      const c = src[i]!
      if (c === '\\') { s += c + (src[i + 1] ?? ''); i += 2; continue }
      if (c === '`') { i++; keep('tpl', s, at); stack.pop(); last = 'str'; return }
      if (c === '$' && src[i + 1] === '{') { i += 2; keep('tpl', s, at); stack.push({ t: 'expr' }); last = '('; return }
      if (c === '\n') line++
      s += c; i++
    }
  }
  while (i < n) {
    const c = src[i]!, d = src[i + 1]
    if (c === '\n') { line++; i++; continue }
    if (/\s/.test(c)) { i++; continue }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++ } i += 2; continue }
    if (c === "'" || c === '"') { str(c); continue }
    if (c === '`') { stack.push({ t: 'tpl' }); tpl(); continue }
    if (c === '/') {
      if (last === '' || last === 'op' || last === '(' || (last === 'word' && KW.has(word))) { const at = line; let s = '', cls = false; i++; while (i < n) { const x = src[i]!; if (x === '\\') { s += x + src[i + 1]; i += 2; continue } if (x === '[') cls = true; else if (x === ']') cls = false; else if ((x === '/' && !cls) || x === '\n') break; s += x; i++ } i++; while (i < n && /[a-z]/.test(src[i]!)) i++; keep('re', s, at); last = 'str'; continue }
      i++; last = 'op'; continue
    }
    if (c === '(') { stack.push({ t: 'paren', callee: callee(i) }); i++; last = '('; continue }
    if (c === ')') { closeTo('paren'); i++; last = ')'; continue }
    if (c === '{') { stack.push({ t: 'brace' }); i++; last = '('; continue }
    if (c === '}') { if (stack.at(-1)?.t === 'expr') { stack.pop(); tpl(); continue } closeTo('brace'); i++; last = ')'; continue }
    if (/[\w$]/.test(c)) { let j = i; while (j < n && /[\w$]/.test(src[j]!)) j++; word = src.slice(i, j); last = /^\d/.test(word) ? 'num' : 'word'; i = j; continue }
    if (c === ']') { i++; last = ')'; continue }
    i++; last = 'op'
  }
  return out
}
/** 写日志的函数，和两个专门的记号。 */
const QUIET = /(^|[.?!])(say|forLog|zhOnly)$|^console\.(error|warn|log|info)$/
/** 一份代码里还写死着的中文：在哪一行、写的什么。 */
export const hardcoded = (src: string): string[] => literals(src).filter((h) => h.kind !== 're' && CJK.test(h.text) && !h.callees.some((c) => QUIET.test(c))).map((h) => `${h.line} 行：${h.text.trim().slice(0, 40)}`)
function files(d: string, ext: RegExp): string[] { return readdirSync(d).flatMap((x) => { const f = path.join(d, x); return statSync(f).isDirectory() ? (x === 'vendor' || x === 'i18n' ? [] : files(f, ext)) : ext.test(x) ? [f] : [] }) }
const holes = (s: string): string => [...new Set([...s.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)].map((x) => x[1]!))].sort().join(',')
/** 英文那一份里，这几句要带着中文：语言那一行两种语言都写；钉钉后台里那一项只有中文名，照着找才找得到。 */
const EN_WITH_ZH = new Set<string>(['web.lang.title', 'web.lang.auto', 'web.lang.zh', 'panel.login.forAdmin', 'link.wrong.fileRights'])

test('检查器自己管用：注释、日志、正则不算，别的中文都抓得到', () => {
  const src = "// 注释里的中文\nconst a = '写死的', b = `也是${a}写死的`, c = /正则/.test(a)\nlog.say(`日志${a}不算`); console.error('这也不算', a); named(x).say('不算'); const d = forLog('只进日志'), e = zhOnly('照着认')\n/* 块注释 */ throw new Error('错误也算')\nconst f = t('key', { n: 1 }), g = a / 2, h = `${a ? '里面的' : ''}`"
  assert.deepEqual(hardcoded(src), ['2 行：写死的', '2 行：也是', '2 行：写死的', '4 行：错误也算', '5 行：里面的'])
})
test('中英两份：名字一样，参数一样，没有空的', () => {
  const Z = zh as Record<string, string>, E = en as Record<string, string>, bad: string[] = []
  for (const k of Object.keys(Z)) if (!(k in E)) bad.push(`英文缺：${k}`)
  for (const k of Object.keys(E)) if (!(k in Z)) bad.push(`中文缺：${k}`)
  for (const k of Object.keys(Z)) {
    if (!(k in E)) continue
    if (holes(Z[k]!) !== holes(E[k]!)) bad.push(`参数不一样：${k}（中文 ${holes(Z[k]!) || '没有'}，英文 ${holes(E[k]!) || '没有'}）`)
    if (!k.startsWith('$') && (!Z[k]!.trim() || !E[k]!.trim())) bad.push(`是空的：${k}`)
    if (CJK.test(E[k]!) && !k.startsWith('$') && !EN_WITH_ZH.has(k)) bad.push(`英文里有中文：${k}`)
  }
  assert.deepEqual(bad, [])
})
test('给人看的代码里没有写死的中文', () => {
  const src = path.join(ROOT, 'src'), bad: string[] = []
  for (const f of files(src, /\.(ts|js|mjs)$/)) for (const h of hardcoded(readFileSync(f, 'utf8'))) bad.push(`${path.relative(ROOT, f)} ${h}`)
  for (const f of files(src, /\.(html|css)$/)) { const text = readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, ''); text.split('\n').forEach((l, i) => { if (CJK.test(l)) bad.push(`${path.relative(ROOT, f)} ${i + 1} 行：${l.trim().slice(0, 40)}`) }) }
  assert.deepEqual(bad, [])
})
test('代码里取的每一句都有，两份里的每一句都有人用', () => {
  const src = path.join(ROOT, 'src'), all = files(src, /\.(ts|js|mjs)$/).map((f) => [path.relative(ROOT, f), readFileSync(f, 'utf8')] as const), Z = zh as Record<string, string>, used = new Set<string>(), bad: string[] = []
  for (const [f, text] of all) for (const x of text.matchAll(/\b(?:m|t|told)\(\s*'([^'\\]+)'/g)) { used.add(x[1]!); if (!(x[1]! in Z)) bad.push(`${f} 取了没有的一句：${x[1]}`) }
  const whole = all.map((x) => x[1]).join('\n')
  for (const k of Object.keys(Z)) if (!k.startsWith('$') && !k.startsWith('time.') && !used.has(k) && !whole.includes(`'${k}'`) && !whole.includes(`'${k.slice(0, k.lastIndexOf('.') + 1)}`)) bad.push(`没人用：${k}`)
  assert.deepEqual(bad, [])
})
test('写成字：换参数、选单复数、几样并列、前后两句、没有的一句写出名字', () => {
  setLang('zh'); assert.equal(lang(), 'zh')
  assert.equal(say(m('time.minutes', { n: 3 })), '3 分钟'); assert.equal(say(m('time.days', { n: 1 }), 'en'), '1 day'); assert.equal(say(m('time.days', { n: 2 }), 'en'), '2 days')
  assert.equal(say(list(['甲', '乙'])), '甲、乙'); assert.equal(say(list(['a', 'b']), 'en'), 'a, b'); assert.equal(say(sent('第一句。', '', '第二句。')), '第一句。第二句。'); assert.equal(say(sent('One.', 'Two.'), 'en'), 'One. Two.')
  assert.equal(say('别人起的名字'), '别人起的名字'); assert.equal(say({ k: 'no.such.key' }), 'no.such.key'); assert.equal(say(null), ''); assert.equal(`${m('mode.auto')}`, '全自动')
  setLang('en'); assert.equal(t('mode.auto'), 'Autopilot'); assert.equal(inZh(m('mode.auto')), '全自动'); assert.equal(`${m('mode.auto')}`, 'Autopilot'); setLang('zh')
  assert.equal(JSON.stringify(m('time.minutes', { n: 3 })), '{"k":"time.minutes","p":{"n":3}}')
})
test('界面收到的情况：每一处「哪一句加参数」都写成字，别人的字和旧记录原样', () => {
  const got = JSON.parse(JSON.stringify({ a: m('mode.off'), b: [m('time.minutes', { n: 2 }), '旧版记下的'], c: { d: m('time.justNow'), n: 1, k: '不是一句', p: null }, e: null })) as unknown
  assert.deepEqual(localize(got, 'en'), { a: 'Silent', b: ['2 min', '旧版记下的'], c: { d: 'Just now', n: 1, k: '不是一句', p: null }, e: null })
  assert.deepEqual(localize(got, 'zh'), { a: '静默', b: ['2 分钟', '旧版记下的'], c: { d: '刚刚', n: 1, k: '不是一句', p: null }, e: null })
})
test('时间的说法两种语言都对', () => {
  const now = new Date(2026, 11, 31, 15, 0).getTime(), at = (d: number, h: number, mi: number): number => new Date(2026, 11, d, h, mi).getTime()
  assert.equal(clock(at(31, 9, 5)), '09:05'); assert.equal(when(at(31, 9, 5), now, 'zh'), '今天 09:05'); assert.equal(when(at(30, 9, 5), now, 'en'), 'Yesterday 09:05'); assert.equal(when(at(3, 9, 5), now, 'zh'), '12 月 3 日 09:05'); assert.equal(when(at(3, 9, 5), now, 'en'), 'Dec 3 09:05')
  assert.equal(lasted(59, 'zh'), '59 秒'); assert.equal(lasted(3700, 'zh'), '1 小时 1 分'); assert.equal(lasted(3600, 'en'), '1 h'); assert.equal(lasted(90000, 'en'), '1 d 1 h'); assert.equal(lasted(86400, 'zh'), '1 天')
})
test('用哪种语言：选了照选的，跟随时照 Orca，Orca 没报过照系统，旧版升上来的先用中文', () => {
  assert.equal(langOf('zh-CN'), 'zh'); assert.equal(langOf('zh_TW.UTF-8'), 'zh'); assert.equal(langOf('en-US'), 'en'); assert.equal(langOf('ja'), 'en'); assert.equal(langOf(''), 'en')
  assert.equal(pickLang('en', 'zh-CN', true, 'zh-CN'), 'en'); assert.equal(pickLang('zh', 'en-US', false, 'en-US'), 'zh')
  assert.equal(pickLang('auto', 'zh-CN', false, 'en-US'), 'zh'); assert.equal(pickLang('auto', 'en-US', true, 'zh-CN'), 'en') // 系统是英文、Orca 是中文的电脑：照 Orca
  assert.equal(pickLang('auto', '', true, 'en-US'), 'zh'); assert.equal(pickLang('auto', '', false, 'en-US'), 'en'); assert.equal(pickLang('auto', '', false, 'zh_CN.UTF-8'), 'zh')
})
