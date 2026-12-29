// 用户文件夹只有一个取法：Windows 上不看 HOME，因为 Orca 和 dws 都不看；别的系统先看 HOME。
import { assert, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { userHome } from '../src/home'
const own = (text: string): boolean => /\b(?:homedir|userInfo|HOME|USERPROFILE|HOMEPATH|HOMEDRIVE)\b/.test(text)
test('Windows 上设了 HOME 也不看；别的系统先看 HOME，没设才问系统', () => {
  const sys = (): string => '系统说的'
  assert.deepEqual([userHome(true, { HOME: '别处' }, sys), userHome(true, {}, sys), userHome(false, { HOME: '别处' }, sys), userHome(false, {}, sys), userHome(false, { HOME: '' }, sys)], ['系统说的', '系统说的', '别处', '系统说的', '系统说的'])
  if (process.platform !== 'win32') assert.equal(userHome(), process.env.HOME || homedir())
})
test('除了 src/home.ts，代码里都不自己找用户文件夹，一律用 userHome', () => {
  for (const s of ['process.env.HOME', "env['HOME']", 'const { HOME } = process.env', 'os.homedir()', 'env.USERPROFILE']) assert.ok(own(s), s); assert.ok(!own('userHome() + HOME_ENV'))
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.(?:ts|js|mjs)$/.test(f)); assert.ok(files.length > 20 && files.includes('home.ts'))
  assert.deepEqual(files.filter((f) => f !== 'home.ts' && own(readFileSync(path.join('src', f), 'utf8'))), [])
})
