// npm test 的入口：只跑插件自己的测试。
// `orca plugin test` 会把文件夹里所有测试都找出来跑，不能限定范围，也不许只给 test/（那样引用不到 src/）。
// 所以先把插件自己的文件复制到临时文件夹，在那里跑，跑完删掉。
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SKIP = new Set(['testing', '.git', '.orca', 'node_modules'])
const copy = mkdtempSync(path.join(tmpdir(), 'dingtalk-plugin-run-')), cli = process.env.ORCA_CLI || 'orca-ide', t0 = Date.now()
let code = 1
try {
  for (const n of readdirSync(root)) if (!SKIP.has(n)) cpSync(path.join(root, n), path.join(copy, n), { recursive: true })
  const r = spawnSync(cli, ['plugin', 'test', copy], { stdio: 'inherit', shell: process.platform === 'win32', timeout: 120000 })
  if (r.error) console.error(`没跑成：${cli} plugin test，${Date.now() - t0}ms，${r.error.code ?? ''} ${r.error.message}。命令名不对的话，用环境变量 ORCA_CLI 指定`)
  else if (r.signal) console.error(`没跑完：${cli} plugin test，${Date.now() - t0}ms，被信号 ${r.signal} 结束`)
  code = r.status ?? 1
} finally { rmSync(copy, { recursive: true, force: true }) }
process.exit(code)
