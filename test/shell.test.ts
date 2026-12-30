// Windows 上经命令行跑的那几处：别人发来的字不能变成命令。这里没有 Windows，用假的 cmd 抄下交给它的那一行，再照命令行的规矩拆开看。
import { assert, test } from 'orca/testing'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runDws } from '../src/dws'
import { listen } from '../src/listen'
import { ask } from '../src/orca/cli'
import { command } from '../src/shell'
const BAD = ['普通 有空格', '" & calc & "', 'a" & calc', '& calc', '| calc', 'x > y < z', '^& calc', '(x) !PATH!', '%PATH%', '100% %PATH% %', '%cd:~,%PATH%', 'C:\\a b\\', 'a\\" & calc', 'a\\\\"b', '', '上一行\n& calc', '--name=a,b']
/** 照 cmd 的规矩：先换 %名字%，再看引号外面有没有起作用的符号，最后像普通程序那样拆成一段一段。 */
function likeCmd(line: string): string[] {
  let s = ''; for (let i = 0; i < line.length; i++) { const e = line[i] === '%' ? line.indexOf('%', i + 1) : -1, name = line.slice(i + 1, e); if (e > i + 1 && name === 'cd:~,') i = e; else { assert.ok(!(e > i && /^PATH(:|$)/.test(name)), `会换成这台电脑的值：${line}`); s += line[i] } }
  let q = false; for (const c of s) { if (c === '"') q = !q; else assert.ok(q || !/[&|<>^()!\r\n]/.test(c), `引号外面有 ${JSON.stringify(c)}：${line}`) } assert.ok(!q, `引号没合上：${line}`)
  const out: string[] = []; let cur = '', has = false; q = false
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') { let n = 0; while (s[i] === '\\') { n++; i++ } if (s[i] === '"') { cur += '\\'.repeat(n >> 1); if (n % 2) { cur += '"'; continue } } else cur += '\\'.repeat(n); has = true; i--; if (s[i + 1] !== '"') continue; i++ }
    if (s[i] === '"') { has = true; if (q && s[i + 1] === '"') { cur += '"'; i++ } else q = !q } else if (s[i] === ' ' && !q) { if (has) out.push(cur); cur = ''; has = false } else { cur += s[i]; has = true }
  }
  if (has) out.push(cur); return out
}
const flat = (a: string[]): string[] => a.map((x) => x.replace(/[\r\n]+/g, ' '))
test('包好以后：每一段原样到程序手里，一个符号都不起作用；不是 .cmd 的不动', () => {
  for (const x of BAD) { const r = command('C:\\有 空格\\orca.cmd', ['chat', x, 'end']); assert.equal(r.shell, true); assert.deepEqual(likeCmd([r.file, ...r.args].join(' ')), flat(['C:\\有 空格\\orca.cmd', 'chat', x, 'end'])) }
  for (const f of ['/usr/bin/dws', 'C:\\x\\orca.exe']) assert.deepEqual(command(f, BAD), { file: f, args: BAD, shell: false })
})
test('三处调用都包了：叫 Orca、跑 dws、收事件', async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'shell-')), note = path.join(d, 'line'), cmd = path.join(d, 'cmd'), cli = path.join(d, 'orca.cmd'), log = { say: () => {}, mask: (s: string) => s } as never
  writeFileSync(cmd, `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(note)},process.argv.at(-1))\n`); writeFileSync(cli, ''); for (const f of [cmd, cli]) chmodSync(f, 0o755)
  const was = Object.getOwnPropertyDescriptor(process, 'platform')!, comspec = process.env.comspec, line = (): string[] => likeCmd(readFileSync(note, 'utf8').replace(/^"(".*)"$/s, '$1'))
  Object.defineProperty(process, 'platform', { ...was, value: 'win32' }); process.env.comspec = cmd
  try {
    await ask(['chat', ...BAD], '测试', { custom: cli, log, timeoutMs: 10000 }, (x) => x); assert.deepEqual(line(), flat([cli, 'chat', ...BAD, '--environment', 'local', '--json']))
    await runDws(cli, ['chat', ...BAD], 10000).done; assert.deepEqual(line(), flat([cli, 'chat', ...BAD]))
    await new Promise<void>((ok) => { listen({ one: cli, cli, args: BAD, log, name: '测试', got: () => {}, link: () => {}, ended: () => ok() }) }); assert.deepEqual(line(), flat([cli, 'event', 'consume', ...BAD, '--flatten', '-f', 'ndjson']))
  } finally { Object.defineProperty(process, 'platform', was); if (comspec === undefined) delete process.env.comspec; else process.env.comspec = comspec }
})
