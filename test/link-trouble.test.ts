// 收发：出错时怎么说，认主人，断开和全部删除。
import { assert } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createLink } from '../src/link'
import { newBinding } from '../src/config'
import { DEFAULTS } from '../src/fields'
import { createLog } from '../src/log'
import { B, box, OWNER, quiet, test, until } from './box'
import { answer, BOTS, CLIENT, ding, fakeDing, fakeOrca, SECRET, sentTo, tmp } from './help'

test('Orca 那头出错：能确定没交到的请他再发；说不准的不重交；原来的聊天关了就开新的', async () => {
  const b = await box(), fail = path.join(b.dir, 'fail-send.json'); b.push('一是什么？'); const s = await b.letter(); answer(b.dir, s, '1'); await b.said(); writeFileSync(path.join(b.dir, 'closed.txt'), s.chat); b.push('二是什么？'); const t = await b.letter(2); assert.equal(t.asked, 'new'); assert.notEqual(t.chat, s.chat)
  writeFileSync(fail, JSON.stringify({ ok: false, error: { code: 'bot_not_found', message: '没有' } })); b.push('三是什么？'); assert.match((await b.said(2)).text, /请再发一次/); writeFileSync(fail, JSON.stringify({ ok: false, error: { code: 'timeout', message: '不知道' } })); b.push('四是什么？'); assert.match((await b.said(3)).text, /可能没处理成/); rmSync(fail); assert.equal(b.sent().length, 2)
  await b.close()
})
test('发回钉钉：连不上再试；对方出错说不准发没发，就不重发，记下来', async () => {
  const b = await box(); let n = 0; b.d.hook = () => (++n === 1 ? { code: 429, body: {} } : { code: 200, body: { errcode: 0 } }); b.push('一是什么？'); answer(b.dir, await b.letter(), '1'); await b.said(); assert.equal(n, 2); n = 0; b.d.hook = () => { n++; return { code: 500, body: {} } }; b.push('二是什么？'); answer(b.dir, await b.letter(2), '2'); const t = await until('记下没发成', async () => (await b.live())?.trouble); assert.match(t.text, /所以没有重发/); assert.equal(n, 1); await b.close()
})
test('认主人：手工连上的，发对口令就认；群里发、发错都不算；扫码连上的，第一句话后换成真名字', async () => {
  const b = await box({ bindings: [B('x1', CLIENT, 'b1', { owner: undefined })] }); assert.ok((await b.ask('owner.code', { id: 'x1' })).ok); const c = (await until('口令', async () => (await b.live())?.code)).code; b.push('绑定-错的'); assert.match((await b.said()).text, /没有认成/); b.push(c); assert.match((await b.said(2)).text, /您是主人/); await until('存下', () => b.config().bindings[0].owner?.staffId === OWNER); await quiet(500); b.push('现在能用吗？'); assert.ok((await b.letter()).body.includes('是主人本人')); await b.close()
  const e = await box({ bindings: [B('x1', CLIENT, 'b1', { owner: { staffId: OWNER, name: '扫码的人', boundAt: 'x' } })] }); e.push('一是什么？'); await until('换名字', () => e.config().bindings[0].owner.name === '甲'); await e.close()
})
test('没确认过的范围不收消息；断开：标签页、记录、密钥、回复地址都清掉', async () => {
  const b = await box(); b.push('一是什么？'); const s = await b.letter(); assert.ok(await until('回复地址', () => b.secrets()['robot.replyHooks.x1'])); assert.ok((await b.ask('connection.remove', { id: 'x1' })).ok); await until('断开', () => !b.d.live.size); assert.deepEqual([Object.keys(b.secrets()), existsSync(path.join(b.root, 'data', 'x1')), existsSync(path.join(b.dir, `term-${s.from}`))], [[], false, false]); await b.close()
  const n = await box({ bindings: [B('x1', CLIENT, 'b1'), B('x2', 'client-two', 'b2')] }); await n.stop(); const c = n.config(); c.bindings[0].access.who = 'everyone'; writeFileSync(path.join(n.root, 'config.json'), JSON.stringify(c)); await n.start(); await until('只连一个', async () => (await n.live('x2')) && n.d.live.size === 1); await quiet(300); assert.equal(await n.live('x1'), null); assert.equal(n.d.live.size, 1); await n.close()
})
test('删除全部：没确认不删；确认后像刚装上；文件夹里别的东西不动', async () => {
  const b = await box(); b.push('一是什么？'); const s = await b.letter(); writeFileSync(path.join(b.root, 'mine.txt'), '别删我'); assert.ok(!(await b.ask('wipe.all', { agreed: false })).ok); assert.ok(b.config().bindings.length); const r = await b.ask('wipe.all', { agreed: true }); assert.ok(r.ok, r.message); await until('断开', () => !b.d.live.size)
  assert.deepEqual([existsSync(path.join(b.root, 'config.json')), readdirSync(path.join(b.root, 'data')), Object.keys(b.secrets()), readFileSync(path.join(b.root, 'mine.txt'), 'utf8'), existsSync(path.join(b.dir, `term-${s.from}`))], [false, [], [], '别删我', false]); assert.ok((await b.state()).rows.every((x) => !x.connection)); await b.close()
})
test('「钉钉」标签页被关了：正在等的请他再发一次；下一句会重新开一个', async () => {
  const dir = tmp(), d = await fakeDing(), b = { ...newBinding('x1'), ...B('x1', CLIENT, 'b1') } as ReturnType<typeof newBinding>, said: string[] = []; b.access = { ...newBinding().access }
  const l = createLink({ binding: b, clientSecret: SECRET, dir: path.join(dir, 'x1'), options: { ...DEFAULTS, apiBase: d.base, quietSeconds: 1, orcaCli: fakeOrca(dir, BOTS) }, botName: '小甲', log: createLog((x) => said.push(x)), hooks: { read: async () => null, keep: async () => {} }, onChange: () => {}, onOwner: () => {}, whois: async () => ({ is: 'unknown', why: '没登录' }), saying: () => {}, onPaused: () => {}, unnamed: () => false, settleMs: 100 })
  try {
    await until('连上', () => d.live.size); d.push(ding(d.base, '一是什么？')); const s = await until('信', () => sentTo(dir)[0]); rmSync(path.join(dir, `term-${s.from}`)); assert.match((await until('告诉他', () => d.said[0])).text, /请再发一次/); assert.match(l.status().trouble!.text, /标签页被关了/); assert.equal(l.status().waiting, 0)
    d.push(ding(d.base, '二是什么？')); const t = await until('新的信', () => sentTo(dir)[1]); assert.notEqual(t.from, s.from); assert.equal(t.asked, s.chat); assert.ok(existsSync(path.join(dir, `term-${t.from}`)))
  } finally { await l.stop(); d.close() }
})
