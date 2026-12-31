import { assert, test } from 'orca/testing'
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { changeBinding, changeOptions, readConfig } from '../src/config'
import { ACCESS_DEFAULTS, DEFAULTS, FIELDS, optionProblem, type Options } from '../src/fields'
import { homePaths, prepareHome } from '../src/home'
import { createLog, explain } from '../src/log'
import { seen, tmp } from './help'
const mode = (p: string) => (statSync(p).mode & 0o777).toString(8), at = (root: string) => homePaths({ DINGTALK_ORCA_HOME: root })

test('统一目录：默认在 home 下，环境变量能改，写相对路径就报错', () => {
  assert.equal(homePaths({}).root, path.join(homedir(), '.dingtalk-orca')); assert.equal(at('/x/y').config, '/x/y/config.json'); assert.throws(() => at('x/y'), /完整路径/)
})
test('统一目录：自己建好，权限只给本人；太松会收紧并说明', () => {
  const h = at(path.join(tmp(), 'a/b')); assert.equal(prepareHome(h).length, 3); for (const d of [h.root, h.data, h.logs]) assert.equal(mode(d), '700')
  writeFileSync(h.config, '{}'); chmodSync(h.config, 0o644); chmodSync(h.logs, 0o755); assert.equal(prepareHome(h).filter((n) => /收紧/.test(n)).length, 2); assert.equal(mode(h.config), '600'); assert.deepEqual(prepareHome(h), [])
})
test('统一目录：指到别人的文件夹或一个文件，就停下，不改它', () => {
  const d = tmp(); chmodSync(d, 0o755); writeFileSync(path.join(d, 'photo.jpg'), ''); assert.throws(() => prepareHome(at(d)), /别的东西/); assert.equal(mode(d), '755'); assert.throws(() => prepareHome(at(path.join(d, 'photo.jpg'))), /不是文件夹/)
})
test('配置：没有文件就是全默认；只改一项不影响别的，也不丢看不懂的项', () => {
  const f = path.join(tmp(), 'config.json'); assert.deepEqual(readConfig(f).config, { bindings: [], options: DEFAULTS })
  writeFileSync(f, '{"version":1,"future":{"a":1},"bindings":[{"id":"x1","later":2}]}'); changeBinding(f, 'x1', { robot: { clientId: 'c' } }); changeBinding(f, 'x1', { access: { files: 'owner' } }); changeBinding(f, 'x2', { bot: { id: 'b', name: '小甲' } }); changeOptions(f, { holdSeconds: 90 })
  const { config, problems } = readConfig(f), [a, b] = config.bindings; assert.equal(a!.robot?.clientId, 'c'); assert.deepEqual(a!.access, { files: 'owner', list: [] }); assert.equal(b!.bot?.name, '小甲'); assert.deepEqual(b!.access, { ...ACCESS_DEFAULTS, list: [] }); assert.equal(config.options.holdSeconds, 90); assert.match(problems.join(), /future：不认识/)
  const raw = JSON.parse(readFileSync(f, 'utf8')); assert.equal(mode(f), '600'); assert.deepEqual(raw.future, { a: 1 }); assert.equal(raw.bindings[0].later, 2); assert.deepEqual(readdirSync(path.dirname(f)), ['config.json'])
  changeBinding(f, 'x1', { access: { files: 'all' as never } }); { const r = readConfig(f); assert.equal(r.config.bindings[0]!.access.files, 'owner'); assert.match(r.problems.join(), /files/) } // 写错了按最严的来
  changeBinding(f, 'x1', { robot: null }); changeOptions(f, { holdSeconds: undefined }); assert.equal(readConfig(f).config.bindings[0]!.robot, null); assert.equal(readConfig(f).config.options.holdSeconds, 60)
})
test('配置坏了：说清楚，不覆盖它，也不抄出内容', () => {
  const f = path.join(tmp(), 'config.json'); for (const bad of ['{"bindings": oops-private', '[]', '{"version":2}', '{"bindings":{}}']) { writeFileSync(f, bad); const r = readConfig(f); assert.ok(r.broken); assert.ok(!r.problems.join().includes('oops')); assert.throws(() => changeBinding(f, 'x', { bot: null }), /没有改动/); assert.equal(readFileSync(f, 'utf8'), bad) }
})
test('配置里个别项不对：逐条说出来；发文件的范围写错只会变窄；老版本那几项写成什么样都不报；密钥写进来会警告', () => {
  const f = path.join(tmp(), 'config.json'), who = { staffId: 's2', name: '乙' }; writeFileSync(f, JSON.stringify({ bindings: [{ id: 'x1', robot: { clientId: 'c', clientSecret: 'x' }, owner: { name: '甲' }, access: { who: 'Everyone', outside: 'no', reply: '', files: 'All', list: [who, { name: '丙' }] } }, { id: 'x2', robot: { clientId: 'c' } }, { id: 'x1' }, {}], options: { quietSeconds: 0, apiBase: 'http://evil.example', nope: 1 } }))
  const { config, problems } = readConfig(f), p = problems.join('\n'); for (const re of [/robot\.clientSecret：密钥不该写/, /第 1 个绑定\.owner 里缺：staffId、boundAt/, /access\.files：只能是.*当作只有主人/, /list 第 2 人/, /第 2 个绑定：这个机器人前面已经绑过/, /第 3 个绑定：id 和前面的重复/, /第 4 个绑定：缺 id/, /quietSeconds.*1 到 60/, /apiBase.*https/, /nope：不认识/]) assert.match(p, re); assert.ok(!/who|outside|reply/.test(p), p)
  assert.equal(config.bindings.length, 1); const b = config.bindings[0]!; assert.equal(b.robot?.clientId, 'c'); assert.equal(b.owner, null); assert.deepEqual(b.access, { files: 'owner', list: [who] }); assert.deepEqual(config.options, DEFAULTS)
})
test('每个配置项都有说明，默认值自己合格', () => { for (const k of Object.keys(FIELDS) as (keyof Options)[]) { assert.ok(FIELDS[k].label && (FIELDS[k].note || ['urgentSeconds', 'slowMinutes', 'autoLimit'].includes(k)), k); assert.equal(optionProblem(k, FIELDS[k].def), '') } })
test('日志：文件夹准备好之前说的话补写进文件，排在最前面，只写一次', () => {
  const log = createLog(() => {}), d = tmp(); log.hideSecret('a-secret'); log.say('插件启动：1.2.3 a-secret'); log.open(d, 14); log.say('后来的'); log.open(d, 14)
  const lines = readFileSync(path.join(d, readdirSync(d)[0]!), 'utf8').trim().split('\n'); assert.equal(lines.length, 2); assert.match(lines[0]!, /^\d{4}-\S+Z 插件启动：1\.2\.3 \*\*\*$/); assert.match(lines[1]!, /后来的$/)
})
test('日志：密钥、令牌、ID 都打码；过期的清掉；写不进去会出声一次', () => {
  const said: string[] = [], log = createLog((l) => said.push(l)), d = tmp(); writeFileSync(path.join(d, '2020-01-01.log'), ''); writeFileSync(path.join(d, 'keep.txt'), '')
  log.hideSecret('a"b/secret+x'); log.hideId('staff-12345'); log.open(d, 14); log.say(`k=a"b/secret+x j=${JSON.stringify('a"b/secret+x')} u=${encodeURIComponent('a"b/secret+x')} id=staff-12345\n第二行 {"accessToken":"zzz"}`)
  const files = readdirSync(d).sort(); assert.equal(files.length, 2); assert.ok(!files.includes('2020-01-01.log')); const text = readFileSync(path.join(d, files[0]!), 'utf8')
  for (const t of [text, said.join()]) { assert.ok(!t.includes('secret+x') && !t.includes('secret%2Bx') && !t.includes('12345') && !t.includes('zzz'), t); assert.match(t, /staf…/) }
  assert.equal(mode(path.join(d, files[0]!)), '600'); assert.equal(text.trim().split('\n').length, 2)
  log.open(path.join(d, 'gone'), 14); log.say('一'); log.say('二'); assert.equal(said.filter((s) => /日志写不进文件/.test(s)).length, 1); assert.match(seen(log.problem()), /ENOENT/)
})
test('错误说得全：带上底层错误码和地址', () => {
  const inner = Object.assign(new AggregateError([Object.assign(new Error('x'), { code: 'ETIMEDOUT', address: '1.2.3.4', port: 443 })]), { code: 'ETIMEDOUT' }); assert.match(explain(new TypeError('fetch failed', { cause: inner })), /fetch failed.*原因=ETIMEDOUT.*1\.2\.3\.4:443/); assert.match(explain('字'), /不是错误对象/)
})
