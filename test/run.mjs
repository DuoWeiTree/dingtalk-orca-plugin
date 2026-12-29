// npm test 的入口：只跑插件自己的测试。
// `orca plugin test` 会把文件夹里所有测试都找出来跑，不能限定范围，也不许只给 test/（那样引用不到 src/）。
// 所以先把插件自己的文件复制到临时文件夹，在那里跑，跑完删掉。Orca 和测试自己的临时文件也放在里面，一起删；中途被强行结束、没来得及删的，下次开头删。
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SKIP = new Set(['testing', '.git', '.orca', 'node_modules'])
const NAME = 'dingtalk-plugin-run-'; for (const n of readdirSync(tmpdir())) if (n.startsWith(NAME)) try { const d = path.join(tmpdir(), n); if (Date.now() - statSync(d).mtimeMs > 3600000) { rmSync(d, { recursive: true, force: true }); console.log(`删掉以前没删完的 ${d}`) } } catch (e) { console.error(`以前的 ${n} 没删掉：${e.code ?? ''} ${e.message}`) }
const base = mkdtempSync(path.join(tmpdir(), NAME)), copy = path.join(base, 'p'), temp = path.join(base, 't'), cli = process.env.ORCA_CLI || 'orca-ide', t0 = Date.now()
let code = 1
try {
  mkdirSync(copy); mkdirSync(temp)
  for (const n of readdirSync(root)) if (!SKIP.has(n)) cpSync(path.join(root, n), path.join(copy, n), { recursive: true })
  const r = spawnSync(cli, ['plugin', 'test', copy], { stdio: 'inherit', env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp }, shell: process.platform === 'win32', timeout: 180000 })
  if (r.error) console.error(`没跑成：${cli} plugin test，${Date.now() - t0}ms，${r.error.code ?? ''} ${r.error.message}。命令名不对的话，用环境变量 ORCA_CLI 指定`)
  else if (r.signal) console.error(`没跑完：${cli} plugin test，${Date.now() - t0}ms，被信号 ${r.signal} 结束`)
  code = r.status ?? 1
} finally { rmSync(base, { recursive: true, force: true }) }
process.exit(code)
