// Windows 的登录工具装在 zip 里：不压缩的、压缩的都取得出来；加了密、zip64、不认识的压缩方法、坏了的，各说各的；包里写的路径不管用。
import { assert, test } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { installDws, Offline, takeOut } from '../src/dws'
import { DEFAULTS } from '../src/fields'
import { createLog } from '../src/log'
import { fakeDws, fakeMirror, npmPack, tgz, zip } from './dws'
import { tmp } from './help'
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(70000, 'dws 中文 ')]), README = { name: 'README.md', body: 'x' }, ZIP = 'dws-windows-amd64.zip'
function log() { const said: string[] = []; return { l: createLog((s) => said.push(s)), all: () => said.join('\n') } }
const take = (inner: Buffer, l = log()) => takeOut(npmPack(ZIP, inner), 'dws.exe', l.l)
/** 说给人看的那句，和日志里的原因。 */
async function bad(inner: Buffer, says: RegExp, why: RegExp = /./): Promise<void> { const l = log(); await assert.rejects(take(inner, l), says); assert.match(l.all(), /取出登录工具失败：dws-windows-amd64\.zip（\d+ 字节），\d+ms，Error: /); assert.match(l.all(), says); assert.match(l.all(), why) }

test('zip 里取得出登录工具：不压缩的、压缩的、后面带一段说明的；日志写明从哪个包取出多大', async () => {
  for (const method of [0, 8]) for (const note of ['', '一段说明']) { const l = log(), got = await take(zip([README, { name: 'dws.exe', body: EXE, method }], note), l); assert.ok(got.equals(EXE)); assert.match(l.all(), new RegExp(`取出登录工具成功：从 dws-windows-amd64\\.zip（\\d+ 字节）里取出 dws\\.exe，${EXE.length} 字节，\\d+ms`)) }
})
test('Linux 和 macOS 的 tar.gz 照旧取得出来', async () => { assert.equal((await takeOut(npmPack('dws-darwin-arm64.tar.gz', tgz('程序')), 'dws', log().l)).toString(), '程序') })
test('加了密、zip64、不认识的压缩方法，说得出是哪一种', async () => {
  await bad(zip([{ name: 'dws.exe', body: EXE, flags: 1 }]), /加了密/); await bad(zip([{ name: 'dws.exe', body: EXE, size: 0xffffffff }]), /zip64/); await bad(zip([{ name: 'dws.exe', body: EXE, method: 9 }]), /压缩方法不认识（9）/)
  const z = zip([README, { name: 'dws.exe', body: EXE }]); z.writeUInt16LE(0xffff, z.length - 12); await bad(z, /zip64/); assert.ok((await take(zip([{ ...README, flags: 1, method: 99 }, { name: 'dws.exe', body: EXE }]))).equals(EXE)) // 别的文件怎么样不管
})
test('坏了的包：没有目录、少一截、内容对不上、解出来比写的大，都不用，也不会一直解下去', async () => {
  const z = zip([{ name: 'dws.exe', body: EXE }]), cut = Buffer.from(z); cut.writeUInt32LE(0x7ffffff0, z.length - 22 - 53 + 20)
  await bad(Buffer.from('不是 zip'), /不完整/, /找不到 zip 的目录/); await bad(z.subarray(0, z.length - 30), /不完整/, /找不到 zip 的目录/); await bad(cut, /不完整/, /少了一截/)
  await bad(zip([{ name: 'dws.exe', body: EXE, crc: 1 }]), /不完整/, /校验值不对/); await bad(zip([{ name: 'dws.exe', body: EXE, size: EXE.length + 1 }]), /不完整/, /应当是/); await bad(zip([{ name: 'dws.exe', body: EXE, size: 10 }]), /不完整/, /ERR_BUFFER_TOO_LARGE/)
})
test('只认最外面那个 dws.exe：带着别的路径的不要；没有就说没有', async () => {
  await bad(zip([{ name: '../../dws.exe', body: EXE }, { name: 'x/dws.exe', body: EXE }, { name: 'C:\\dws.exe', body: EXE }, { name: '/dws.exe', body: EXE }]), /没有登录工具/, /里面没有 dws\.exe/)
  const l = log(); await assert.rejects(takeOut(npmPack('dws.7z', EXE), 'dws.exe', l.l), /没有登录工具/); assert.match(l.all(), /没有 assets 里的 zip 或 tar\.gz/)
})
test('从镜像下载一个 zip 的包，装到插件自己的文件夹，运行得了；旁边不留别的文件', async () => {
  const old = process.env.HOME, home = tmp(), d = fakeDws(), l = log(), m = await fakeMirror(d.code, { name: ZIP, body: zip([README, { name: '../跑出去', body: 'x' }, { name: 'dws', body: d.code }]) }); process.env.HOME = home
  try {
    const at = await installDws({ ...DEFAULTS, npmBase: m.base }, l.l, new AbortController().signal); assert.equal(at, path.join(home, '.dingtalk-orca/bin/dws')); assert.equal(readFileSync(at, 'utf8'), d.code); assert.equal(statSync(at).mode & 0o777, 0o755); assert.deepEqual([readdirSync(path.dirname(at)), readdirSync(home), existsSync(path.join(home, '.dingtalk-orca/跑出去'))], [['dws'], ['.dingtalk-orca'], false])
    assert.match(l.all(), /下载登录工具成功：127\.0\.0\.1:\d+\/dingtalk-workspace-cli-\S+-1\.0\.74\.tgz，HTTP 200，\d+ 字节，\d+ms[\s\S]*校验对了[\s\S]*取出登录工具成功[\s\S]*登录工具装好了/)
  } finally { process.env.HOME = old; m.close() }
})
test('下载不成：一直不回应是超时，端口没开是连不上，日志里分得清，都写着连的是谁、等了多久', async () => {
  const own = AbortSignal.timeout, srv = http.createServer(() => { /* 一直不回应 */ }); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`, old = process.env.HOME; process.env.HOME = tmp()
  const go = async (): Promise<string> => { const l = log(); await assert.rejects(installDws({ ...DEFAULTS, npmBase: base }, l.l, new AbortController().signal), (e) => e instanceof Offline); return l.all() }
  try { AbortSignal.timeout = () => own.call(AbortSignal, 60); assert.match(await go(), /第 2 次失败：127\.0\.0\.1:\d+\/dingtalk-workspace-cli-\S+\.tgz，\d+ms，TimeoutError/); AbortSignal.timeout = own; srv.closeAllConnections(); srv.close(); const s = await go(); assert.match(s, /第 2 次失败：127\.0\.0\.1:\d+\/\S+，\d+ms，TypeError: fetch failed.*ECONNREFUSED/); assert.ok(!s.includes('TimeoutError')) }
  finally { AbortSignal.timeout = own; process.env.HOME = old; srv.close() }
})
