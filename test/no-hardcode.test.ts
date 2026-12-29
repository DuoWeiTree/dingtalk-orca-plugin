// 守住「通用」：代码、默认配置、测试里不能有任何一个人、一台电脑、一个组织特有的值。
// 规则查得出样子的，这里直接查；查不出样子的（名字之类），从这台电脑自己的配置里读出来比对，只报文件和种类，不打印值。
import { assert, test } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir, hostname, userInfo } from 'node:os'
import path from 'node:path'
import { SCANNER } from '../src/fields'
import { homePaths } from '../src/home'
const ROOT = process.cwd(), SKIP = new Set(['node_modules', 'testing', '.git', '.orca', 'package-lock.json'])
function files(d: string): string[] { return readdirSync(d).filter((n) => !SKIP.has(n)).flatMap((n) => { const f = path.join(d, n); return statSync(f).isDirectory() ? files(f) : [f] }) }
export const RULES: [string, RegExp][] = [
  ['某个人的 home 路径', /(?:\/home\/|\/Users\/|[A-Z]:\\+Users\\+)[A-Za-z0-9._-]+/], ['钉钉应用或组织的 ID', /\bding[a-z0-9]{12,}\b/i], ['像人员 ID 的长数字', /(?<![\d.])\d{12,}(?![\d.])/],
  ['写死的端口', /(?:127\.0\.0\.1|localhost|0\.0\.0\.0):[1-9]\d{2,}/], ['邮箱', /[\w.+-]+@[\w-]+\.(?:com|cn|net)\b/], ['长得像密钥的串', /(?<![\w/+-])(?=[\w-]*\d)(?=[\w-]*[a-z])(?=[\w-]*[A-Z])[\w-]{40,}(?![\w-])/]
]
export function scan(text: string, mine: [string, string][] = []): string[] {
  return [...RULES.filter(([, re]) => re.test(text)).map(([k]) => k), ...mine.filter(([, v]) => text.includes(v)).map(([k]) => k)]
}
function mine(): [string, string][] {
  const out: [string, string][] = [['这台电脑的 home 路径', homedir()], ['这台电脑的名字', hostname()]]
  if (userInfo().username.length > 3) out.push(['这台电脑的用户名', userInfo().username])
  const f = homePaths({}).config // 使用者自己的真配置
  if (existsSync(f)) { const c = JSON.parse(readFileSync(f, 'utf8')); for (const b of c.bindings ?? []) out.push(['机器人 ID', b.robot?.clientId], ['主人 ID', b.owner?.staffId], ['主人名字', b.owner?.name], ['bot 的 ID', b.bot?.id], ['bot 名字', b.bot?.name], ...(b.access?.list ?? []).flatMap((p: { staffId: string; name: string }): [string, string][] => [['名单里的 ID', p.staffId], ['名单里的名字', p.name]])) }
  return out.filter(([, v]) => typeof v === 'string' && v.length > 1 && v !== SCANNER) // 占位的名字不算谁的名字
}
test('扫描器自己管用：每种都抓得到', () => {
  const n = '7'.repeat(16), bad = ['/home/' + 'someone/x', 'ding' + 'abcd1234efgh5678', n, '127.0.0.1:' + '47631', 'a@' + 'b.com', 'Ab1'.repeat(15)]
  bad.forEach((b, i) => assert.deepEqual(scan(`x = '${b}'`), [RULES[i]![0]])); assert.deepEqual(scan('叫小甲', [['名字', '小甲']]), ['名字'])
})
test('插件里没有任何因人、因电脑而异的值', () => {
  const all = files(ROOT), own = mine(); assert.ok(all.length > 20)
  const found = all.flatMap((f) => scan(readFileSync(f, 'utf8'), own).map((k) => `${path.relative(ROOT, f)}：${k}`)); assert.deepEqual(found, [])
})
