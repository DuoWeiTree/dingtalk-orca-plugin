// 扛得住：假死探测、长连接自己的收发、看护、说清为什么重启、bot 暂停。
import { assert, test as plain } from 'orca/testing'
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { runStream, type Live } from '../src/dingtalk/stream'
import { createLog } from '../src/log'
import { beginRun, whyStarted } from '../src/runs'
import { inZh } from '../src/text'
import { box, quiet, test, until } from './box'
import { answer, BOTS, CLIENT, fakeDing, fakeOrca, SECRET, tmp } from './help'
const PROBE = { idleMs: 200, waitMs: 200 }
async function stream(d: Awaited<ReturnType<typeof fakeDing>>, probe = PROBE) {
  const said: string[] = [], states: Live[] = [], got: unknown[] = [], ac = new AbortController(), run = runStream({ apiBase: d.base, clientId: CLIENT, clientSecret: SECRET, signal: ac.signal, log: createLog((x) => said.push(x)), onMessage: (m) => got.push(m), onStatus: (s) => states.push(s), waits: [0.05], probe })
  await until('连上', () => d.live.size); return { said, states, got, log: () => said.join('\n'), async end() { ac.abort(); await run; d.close() } }
}
plain('假死：不回应探测就当断线，马上重连；断的时间从最后一次有动静算起；一直有回应就不动它', async () => {
  const d = await fakeDing(), s = await stream(d); await until('回应了', () => /会回应主动探测/.test(s.log())); await quiet(1500); assert.equal(d.connects, 1); assert.ok(d.pinged >= 3); assert.ok(!/断了/.test(s.log()))
  d.pongs = false; const t0 = Date.now(); await until('发现断了', () => s.states.find((x) => x.state === 'down')); assert.ok(Date.now() - t0 < 3000); assert.match(s.log(), /再问一次[\s\S]*主动问了 2 次都没有回应/); const down = s.states.find((x) => x.state === 'down')!; assert.equal(inZh(down.why), '钉钉没有回应'); assert.ok(down.since <= t0 + 300); d.pongs = true; await until('重连', () => d.connects >= 2 && s.states.at(-1)!.state === 'on'); await s.end()
})
plain('对方从来不回应探测：不误当断线，退回老办法，只说一次', async () => {
  const d = await fakeDing(); d.pongs = false; const s = await stream(d); await quiet(1800); assert.equal(d.connects, 1); assert.equal(s.log().split('改用「三分钟没动静算断」').length, 2); d.frame({ type: 'SYSTEM', headers: { topic: 'ping', messageId: 'p1' }, data: '{}' }); await until('确认', () => d.acks.includes('p1')); await s.end()
})
plain('长连接：长消息、拆成几段的消息、粘在一起的消息都收得全；对方乱来就断开重连', async () => {
  const d = await fakeDing(), s = await stream(d), raw = (b: Buffer) => { for (const x of d.live) x.write(b) }, msg = (id: string, text: string) => Buffer.from(JSON.stringify({ type: 'CALLBACK', headers: { topic: '/v1.0/im/bot/messages/get', messageId: id }, data: JSON.stringify({ text }) })), head = (first: number, n: number) => { if (n < 126) return Buffer.from([first, n]); if (n < 65536) return Buffer.from([first, 126, n >> 8, n & 255]); const h = Buffer.alloc(10); h[0] = first; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); return h }
  const long = msg('big', '长'.repeat(40000)); raw(Buffer.concat([head(0x81, long.length), long])); await until('长的', () => d.acks.includes('big')); assert.equal((s.got[0] as { text: string }).text.length, 40000)
  const m = msg('cut', '拆成😀三段'), a = m.subarray(0, 100), b = m.subarray(100, 104), c = m.subarray(104), all = Buffer.concat([head(0x01, a.length), a, Buffer.from([0x89, 0]), head(0x00, b.length), b, head(0x80, c.length), c, head(0x81, m.length), m]); for (let i = 0; i < all.length; i += 37) { raw(all.subarray(i, i + 37)); await new Promise((r) => setTimeout(r, 1)) } await until('两条', () => s.got.length === 3); assert.deepEqual(s.got.slice(1), [{ text: '拆成😀三段' }, { text: '拆成😀三段' }])
  raw(Buffer.from([0xf1, 0])); await until('重连', () => d.connects === 2); assert.match(s.log(), /代码 1002 对方发来的格式不对/); await s.end()
})
test('没等到回答时对方又说了新的：回答前面标明是回哪一句；没有新的就不加', async () => {
  const b = await box(); b.push('一共有多少个？'); const s = await b.letter(); b.push('顺便看下明天天气？'); const t = await b.letter(2); answer(b.dir, s, '12 个'); assert.equal((await b.said()).text, '回复您说的「一共有多少个？」：\n\n12 个'); answer(b.dir, t, '晴'); assert.equal((await b.said(2)).text, '晴'); await b.close()
})
test('bot 暂停：退回来的如实说「暂停着」，同一个会话不反复说；面板马上变；恢复以后照常', async () => {
  const b = await box(), fail = path.join(b.dir, 'fail-send.json'), paused = { ok: true, result: { bots: [{ ...BOTS.result.bots[0], paused: true }, BOTS.result.bots[1]] } }; fakeOrca(b.dir, paused); writeFileSync(fail, JSON.stringify({ ok: false, error: { code: 'runtime_error', message: '小甲 is paused, so do the work yourself' } }))
  b.push('一是什么？'); assert.match((await b.said()).text, /暂停着，这句没有处理/); await until('面板', async () => (await b.state()).rows[0]!.connection!.health.word === 'bot 暂停了'); b.push('二是什么？'); await until('第二句', () => /十分钟内说过/.test(b.logs())); assert.equal(b.d.said.length, 1); assert.equal((await b.live())!.waiting, 0)
  fakeOrca(b.dir, BOTS); writeFileSync(fail, ''); const { rmSync } = await import('node:fs'); rmSync(fail); b.push('三是什么？'); answer(b.dir, await b.letter(), '3'); assert.equal((await b.said(2)).text, '3'); await b.close()
})
test('回答发到一半插件停了：再起来不重发，告诉对方可能没发全', async () => {
  const b = await box(); b.push('办一件事。'); const s = await b.letter(); answer(b.dir, s, '行'); await b.said(); await quiet(300); await b.stop(); const f = path.join(b.root, 'data', 'x1', 'state.json'), st = JSON.parse(readFileSync(f, 'utf8')); assert.equal(st.jobs[0].step, 'answered'); st.jobs[0].replying = 1; writeFileSync(f, JSON.stringify(st)); await b.start(); assert.match((await b.said(2)).text, /可能没发全/); await quiet(300); assert.equal(b.d.said.length, 2); await b.close()
})
plain('为什么重启：Orca 重开、文件改了、自己出错、被强行结束、停用再启用，都说得出', () => {
  const now = { at: 9000, orca: 1, files: { a: '1' } }, old = { at: 1, orca: 1, files: { a: '1' }, stopped: 5000, crash: '' }
  assert.match(whyStarted(null, now), /第一次/); assert.match(whyStarted({ ...old, orca: 2 }, now), /^Orca 重新打开了（上次是正常停下的，隔了 4 秒）$/); assert.match(whyStarted({ ...old, orca: 2, stopped: 0 }, now), /Orca 重新打开了（上次没有正常停下）/); assert.match(whyStarted({ ...old, files: { a: '2', b: '1' } }, now), /文件改了 2 个：a、b，Orca 重新载入/); assert.match(whyStarted({ ...old, stopped: 0, crash: 'Error: 坏了' }, now), /自己出错退出了：Error: 坏了/); assert.match(whyStarted({ ...old, stopped: 0 }, now), /强行结束/); assert.match(whyStarted(old, now), /停用又启用/)
  assert.match(whyStarted({ ...old, stopped: 0, asked: 8000 }, now, true), /停用又启用.*（上次是正常停下的，1 秒前开始停，还在收尾）/); assert.match(whyStarted({ ...old, files: { a: '2' }, stopped: 0, asked: 6000 }, now), /文件改了 1 个：a，Orca 重新载入了它（上次是正常停下的，3 秒前开始停，收尾没做完）/); assert.match(whyStarted({ ...old, files: { a: '2' }, stopped: 0 }, now, true), /（上次那一份还没停下）/)
  const d = tmp(), f = path.join(d, 'run.json'), src = path.join(d, 'p'), say: string[] = []; mkdirSync(path.join(src, '.orca'), { recursive: true }); writeFileSync(path.join(src, 'x.ts'), '1'); beginRun(f, src, (s) => say.push(s)).stopped(); utimesSync(path.join(src, 'x.ts'), 1, 1); writeFileSync(path.join(src, '.orca', 'y'), ''); assert.match(beginRun(f, src, (s) => say.push(s)).why, /内容没变/); writeFileSync(path.join(src, 'x.ts'), '2'); const r = beginRun(f, src, (s) => say.push(s)); assert.match(r.why, /文件改了 1 个：x\.ts/); r.crashed(new Error('炸了', { cause: { code: 'ECONNRESET' } })); assert.match(beginRun(f, src, (s) => say.push(s)).why, /炸了.*ECONNRESET/); const two = path.join(d, 'p2'); mkdirSync(two); writeFileSync(path.join(two, 'x.ts'), '1'); writeFileSync(path.join(two, 'z.ts'), '1'); beginRun(f, src, (s) => say.push(s)).stopped(); { const w = beginRun(f, two, (s) => say.push(s)); assert.match(w.why, /换了一个文件夹：从 .*p 换到 .*p2（上次是正常停下的/); assert.ok(!w.why.includes('改了')); w.stopped() } writeFileSync(path.join(two, 'x.ts'), '22'); assert.match(beginRun(f, two, (s) => say.push(s)).why, /改了 1 个：x\.ts/)
  writeFileSync(f, '{坏'); assert.match(beginRun(f, src, (s) => say.push(s)).why, /第一次/); assert.match(say.join(), /读不出来/)
})
plain('重新装的和文件改了分得开；上一版的记录里没有内容，分不出时不说成改了', () => {
  const run = (a: Record<string, string>, b: Record<string, string>): string => whyStarted({ at: 1, orca: 1, files: a, stopped: 5000, crash: '' }, { at: 9000, orca: 1, files: b })
  assert.match(run({ a: '1-10-x', b: '2-10-y' }, { a: '1-20-x', b: '2-20-y' }), /^插件的文件全都重新放过，内容没变，像是重新装的，/); assert.match(run({ a: '1-10', b: '2-10' }, { a: '1-20-x', b: '2-20-y' }), /全都重新放过，大小没变，像是重新装的/)
  assert.match(run({ a: '1-10-x', b: '2-10-y' }, { a: '1-20-z', b: '2-20-y' }), /改了 1 个：a，别的也都重新放过，像是装了另一版/); assert.match(run({ a: '1-10-x', b: '2-10-y' }, { a: '1-20-z', b: '2-10-y' }), /^插件的文件改了 1 个：a，Orca/)
  assert.match(run({ a: '1-10', b: '2-10' }, { a: '1-20-x', b: '2-10-y' }), /1 个文件重新存过，大小没变，内容变没变看不出来/); assert.match(run({ a: '1-10', b: '2-10' }, { a: '1-10-x', b: '2-10-y' }), /停用又启用/)
})
test('启动日志写着为什么启动；「打开总览」去叫 Orca 开面板，用的是查来的全名', async () => {
  const b = await box(); assert.match(b.logs(), /这次为什么启动：没有上次的记录/); const none = await b.command('open'); assert.match(String(none), /钉钉：/); await b.stop(); await b.start(); await b.command('open'); await until('原因', () => /这次为什么启动：[^\n]*(停用又启用|正常停下)/.test(b.logs())); const calls = readFileSync(path.join(b.dir, 'calls.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)[0].join(' ')); assert.equal(calls.filter((c) => c.startsWith('plugin open someone.dingtalk --panel main')).length, 2); await b.close()
})
