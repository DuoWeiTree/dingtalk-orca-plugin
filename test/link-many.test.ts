// 收发：多个连接、限次数、断线、重启。
import { assert } from 'orca/testing'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { B, box, OWNER, quiet, test, until } from './box'
import { answer, CLIENT, ding as raw } from './help'

test('两个连接同时开着：各走各的，不串话', async () => {
  const b = await box({ bindings: [B('x1', CLIENT, 'b1'), B('x2', 'client-two', 'b2')] }); b.push('你是谁？'); const [s, t] = [await b.letter(), await b.letter(2)]; assert.deepEqual([s.to, t.to].sort(), ['bot:b1', 'bot:b2']); assert.notEqual(s.from, t.from); assert.notEqual(s.chat, t.chat); const one = s.to === 'bot:b1' ? s : t; answer(b.dir, one, '我是小甲'); await b.said(); await quiet(2500); assert.equal(b.d.said.length, 1); await b.close()
})
test('刷得太快：到上限就请他等一会儿，不再交给 bot，也不反复回', async () => {
  const b = await box({ options: { askLimit: 2 } }); for (const [i, x] of ['一是什么？', '二是什么？', '三是什么？', '四是什么？'].entries()) { b.push(x); await (i < 2 ? b.letter(i + 1) : quiet(1500)) } assert.equal(b.sent().length, 2); assert.match((await b.said()).text, /先歇一会儿/); assert.equal(b.d.said.length, 1); await b.close()
})
test('断线：自动重连，断过几次、多久都看得到；连不上时如实显示；重复推来的只处理一次', async () => {
  const b = await box(); const m = raw(b.d.base, '在不在都行，帮我记一下。'); b.d.push(m); await b.letter(); b.d.gate = 503; b.d.cut(); const w = await until('显示断了', async () => { const r = (await b.state()).rows[0]!.connection!; return r.health.word === '重连中' && r }); assert.ok(w.live!.downSince); assert.notEqual((await b.state()).overall.tone, 'success'); b.d.gate = 200; await b.up(); const t = await until('恢复', async () => { const x = await b.live(); return x && !x.downSince && x.downTimes && x }); assert.equal(t.downTimes, 1); assert.ok(t.lastAt)
  b.d.push(m); await quiet(); assert.equal(b.sent().length, 1); b.d.swap(); await until('换连接', () => b.d.connects === 3); assert.equal((await b.live())!.downTimes, 1); assert.match(b.logs(), /之前断了 \d+ 秒，第 \d+ 次重连/); await b.close()
})
test('钉钉不让连：说收不到消息，不会一直猛敲门', async () => { const b = await box(); b.d.gate = 403; b.d.cut(); const h = await until('显示收不到', async () => { const x = (await b.state()).rows[0]!.connection!.health; return x.word === '收不到消息' && x }); assert.equal(h.tone, 'danger'); assert.match(b.logs(), /HTTP 403.*300 秒后重连/); await b.close() })
test('重启：没答完的接着等，答案照样发回；攒到一半的话不丢；收过的不重复', async () => {
  const b = await box(), m = raw(b.d.base, '等会儿再答我。'); b.d.push(m); const s = await b.letter(); await until('记成在等', () => /"step":"waiting"/.test(readFileSync(path.join(b.root, 'data', 'x1', 'state.json'), 'utf8'))); b.push('还有一件事', { conversationId: 'c9' }); await until('收下', () => b.d.acks.length === 2); await b.stop(); answer(b.dir, s, '好了'); await b.start(); assert.equal((await b.said()).text, '好了'); assert.match((await b.letter(2)).subject, /还有一件事/); await b.up(); b.d.push(m); await quiet(); assert.equal(b.sent().length, 2); await b.close()
})
test('停在说不准的一步：不重交、不重发，告诉对方，面板也看得到', async () => {
  const b = await box(); b.push('办一件事。'); const s = await b.letter(); answer(b.dir, s, '行'); await b.said(); await quiet(300); await b.stop(); const f = path.join(b.root, 'data', 'x1', 'state.json'), st = JSON.parse(readFileSync(f, 'utf8')); st.jobs[0].step = 'sending'; st.inbox = [[st.jobs[0].ask.open[0], { name: '甲', staffId: OWNER, group: false, groupName: '', text: '办一件事。', attach: [], robotCode: '', quote: null, quoteAttach: null }]]; writeFileSync(f, JSON.stringify(st)); await b.start(); assert.match((await b.said(2)).text, /可能没处理成/); await quiet(300); assert.equal(b.sent().length, 1); assert.match((await until('面板', () => b.live()))!.trouble!.text, /没有重交/); await b.close()
})
test('重新检查时密钥没读出来：正在收的不停；照样能收能答', async () => {
  const b = await box(); b.respond('secrets.get', () => { throw new Error('一时读不出来') }); assert.ok((await b.ask('check.run')).ok); await until('查完', async () => !(await b.state()).checking); await quiet(300); assert.deepEqual([b.d.live.size, b.d.connects], [1, 1]); assert.match(b.logs(), /读机密存储失败/); b.push('还在的话帮我看下。'); answer(b.dir, await b.letter(), '在'); assert.equal((await b.said()).text, '在'); await b.close()
})
