import { assert, test } from 'orca/testing'
import { chmodSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { checkCredentials } from '../src/dingtalk/credentials'
import { createLog } from '../src/log'
import { listBots } from '../src/orca/bots'
import { findOrca } from '../src/orca/cli'
import { BOTS, CLIENT, fakeDing, fakeOrca, SECRET, seen, tmp } from './help'
const logger = () => { const said: string[] = [], log = createLog((l) => said.push(l)); log.hideSecret(SECRET); log.hideSecret('wrong-secret'); return { said, log } }
test('核对凭据：对、错、限流、乱回、超时、连不上，各说各的，日志不漏密钥', async () => {
  const d = await fakeDing(), { said, log } = logger()
  try {
    assert.deepEqual(await checkCredentials(d.base + '/', CLIENT, SECRET, log), { kind: 'ok' })
    const bad = await checkCredentials(d.base, CLIENT, 'wrong-secret', log); assert.equal(bad.kind, 'rejected'); assert.ok(!JSON.stringify(bad).includes('wrong-secret'))
    for (const [mode, re] of [['busy', /429/], ['html', /502/], ['hang', /没有回应/]] as const) { d.mode = mode; const v = await checkCredentials(d.base, CLIENT, SECRET, log, 300); assert.equal(v.kind, 'unreachable'); assert.match(JSON.stringify(seen(v)), re) }
  } finally { d.close() }
  assert.match(JSON.stringify(seen(await checkCredentials(d.base, CLIENT, SECRET, log))), /连不上（ECONNREFUSED/)
  const all = said.join('\n'); assert.ok(!all.includes(SECRET) && !all.includes('wrong-secret') && !all.includes('never-log'), all); assert.match(all, /127\.0\.0\.1:\d+\/v1\.0\/oauth2\/accessToken，\d+ms.*ECONNREFUSED/); assert.match(all, /TimeoutError/)
})
test('找 Orca 命令：先用配置的，再用 Orca 自己放的，再找 PATH；Linux 上不会误用读屏软件', () => {
  const a = tmp(), b = tmp(), f = fakeOrca(b, BOTS); writeFileSync(path.join(a, 'orca'), '', { mode: 0o755 })
  assert.equal(findOrca('', { PATH: `${a}${path.delimiter}${b}` }, 'linux'), f); assert.equal(findOrca('', { PATH: a }, 'linux'), null); assert.equal(findOrca('', { PATH: a }, 'darwin'), path.join(a, 'orca')); assert.equal(findOrca('/none', { PATH: b }), null); assert.equal(findOrca(f, {}), f)
})
test('列 bot：成功、Orca 报错、乱回、不能运行、不回应，都说得清', async () => {
  const { said, log } = logger(), d = tmp(), f = fakeOrca(d, BOTS), r = await listBots(f, log); assert.ok(r.ok && r.bots.length === 2 && r.bots[1]!.paused)
  assert.deepEqual(JSON.parse(readFileSync(path.join(d, 'calls.txt'), 'utf8').trim())[0], ['bot', 'list', '--environment', 'local', '--json'])
  const fail = async (body: string, re: RegExp) => { writeFileSync(f, body); chmodSync(f, 0o755); const x = await listBots(f, log, 1500); assert.ok(!x.ok); assert.match(x.ok ? '' : seen(x.why), re) }
  await fail('#!/bin/sh\necho \'{"ok":false,"error":{"code":"runtime_down","message":"没开"}}\'; exit 1', /runtime_down 没开/); await fail('#!/bin/sh\necho hi', /看不懂/); await fail('#!/no/such/shell\n', /ENOENT/); await fail('#!/bin/sh\nexec sleep 9', /没有回应/); chmodSync(f, 0o644); assert.match(JSON.stringify(seen(await listBots(f, log))), /用不了/); assert.match(said.join('\n'), /bot list，\d+ms，退出码 1/)
})
