// 全自动，不顺的时候：没得到回应、切回、bot 暂停、换 bot、事后对一遍。
import { assert } from 'orca/testing'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { quiet, until } from './box'
import { bots, FAST, news, pc, say, sql, test } from './events-box'
import { ME } from './dws'
import { answer, OPENED } from './help'
const TAG = /\[\[DINGTALK-REPLY-\w+\]\]/, back = (body: string, text: string): string => `${TAG.exec(body)?.[0] ?? '没有记号'}\n${text}`
type Box = Awaited<ReturnType<typeof pc>>
const auto = async (plan = {}, options = {}): Promise<Box> => { const b = await pc(plan, { ...FAST, ...options }, 'auto'); await b.open('dm', 'group', 'at'); return b }
const issue = (b: Box, w: RegExp) => until(`最近问题里有 ${w}`, async () => (await b.state()).issues.find((i) => !i.endAt && w.test(i.msg)), 30000)

test('没得到回应：用同一个编号再发，对方只收到一条；明说不行的不再试，告诉主人', async () => {
  const b = await auto({ send: 'lost1' }); b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await news(b, 1); answer(b.dir, one, back(one.body, '三楼')); await until('记着没发成', () => b.sql("SELECT v FROM meta WHERE k='outbox'").length && b.dws.tries() === 1); await quiet(300); sql("UPDATE meta SET v=json_set(v,'$[0].next',0) WHERE k='outbox'"); await b.stop(); await b.start(); await until('又发了一次', () => b.dws.tries() === 2); assert.equal(b.dws.sent().length, 1); await until('不再留着', () => !b.sql("SELECT v FROM meta WHERE k='outbox'").length); assert.match(b.logs(), /第 2 次才成/)
  b.dws.set({ send: 'refuse' }); b.dws.feed(say('o2o_all', '投影仪在哪', { conversation_id: 'c2' })); const two = await until('第二封', () => b.news().find((x) => x.body.includes('投影仪'))); answer(b.dir, two, back(two.body, '三楼')); await issue(b, /回复没发出去/); await quiet(500); assert.equal(b.dws.tries(), 3)
})
test('切回：马上不再发；没回完的告诉主人；没确认进不了全自动；默认时全停', async () => {
  const b = await auto(); b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await news(b, 1); await until('记下了', () => /交给 bot 了：1 件/.test(b.logs())); const r = await b.mode('copilot') as { ok: boolean; message: string }; assert.deepEqual(r, { ok: true, message: '已结束全自动，切回「副驾驶」' }); answer(b.dir, one, back(one.body, '三楼')); const left = await until('说没回完', () => b.news().find((x) => /还没回完的有：「来信人甲」/.test(x.body))); assert.match(left.body, /副驾驶/); await quiet(2500); assert.equal(b.dws.tries(), 0); assert.equal(b.dws.live().length > 0, true)
  assert.deepEqual(await b.mode('auto', 'b1', false), { ok: false, message: '全自动要先确认' }); assert.equal((await b.state()).mode, 'copilot'); assert.equal((await b.mode('auto') as { message: string }).message, '已开启「全自动」（小甲）'); await b.mode('off'); await until('全停', () => !b.dws.live().length); await until('写着默认', async () => (await b.state()).mode === 'off')
})
test('正交着的时候切回：不发，原话再交给副驾驶提醒一遍，不会没人管', async () => {
  const b = await auto(); writeFileSync(path.join(b.dir, 'slow'), ''); b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await until('正在交', () => b.news()[0]); await b.mode('copilot'); answer(b.dir, one, back(one.body, '三楼'))
  const again = await until('又提醒了', () => b.news().find((x) => x !== one && x.id !== one.id && /会议室在几楼/.test(x.body))); assert.match(again.body, /副驾驶/); assert.match(b.logs(), /交到的时候已经停下了/); await quiet(2500); assert.equal(b.dws.tries(), 0)
})
test('bot 暂停、被删：如实说停了，不再发；换一个接着来，没交的不丢', async () => {
  const b = await auto(); bots(b.dir, [{ id: 'b1', name: '小甲', paused: true }, { id: 'b2', name: '小乙', paused: false }]); await b.ask('check.run'); const s = await until('说停了', async () => { const x = await b.state(); return x.halt && x }); assert.deepEqual([s.halt!.why, s.halt!.mode, s.overall.text, s.overall.tone], ['paused', 'auto', '钉钉：全自动已暂停', 'danger'])
  b.dws.feed(say('o2o_all', '停着的时候来的')); await until('先攒着', () => b.sql('SELECT * FROM pending').length === 1); assert.equal((await b.mode('auto', 'b2') as { message: string }).message, '已改由「小乙」继续'); const one = await until('交给小乙', () => b.news().find((x) => x.to === 'bot:b2')); assert.match(one.body, /停着的时候来的/); assert.equal((await b.state()).halt, null)
})
test('插件自己发的不当成别人发的；别人带 AI 标记发的照样说', async () => {
  const b = await auto(); b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await news(b, 1); answer(b.dir, one, back(one.body, '三楼')); const [x] = await until('回了', () => b.dws.sent().length && b.dws.sent()); const at = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '), m = (id: string) => ({ openMessageId: id, conv: 'conv-never-log', createTime: at, senderOpenDingTalkId: 'open-me', sender: '小测', messageAiSendFlag: 'true' })
  b.dws.set({ own: [m(`m-task-${x!.key}`), m('someone-else')] }); await b.stop(); await b.start(); await issue(b, /有 1 条带 AI 标记的消息用你的名义发出去了/)
})
const pages = (): number => (existsSync(OPENED) ? readFileSync(OPENED, 'utf8').split('\n').filter((l) => /^\S+ https:\/\/login\.dingtalk\.com\/pat/.test(l)).length : 0)
test('钉钉要先授权：发一次就停下，只提醒，不弹网页；点重试才打开网页；授权好了才接着发；重开还记得', async () => {
  const b = await auto({ send: 'pat' }), n0 = pages(); b.dws.feed(say('o2o_all', '打印机在哪')); const one = await news(b, 1); b.dws.feed(say('o2o_all', '车位在哪', { conversation_id: 'c1' })); const other = await news(b, 2); answer(b.dir, one, back(one.body, '二楼'))
  const see = async (what: string, w: RegExp) => { const m = await until(what, () => b.news().find((x) => w.test(x.body))); answer(b.dir, m, '好了'); return m }
  await see('说没发出去', /回复没发出去（钉钉要你先授权（PAT/); await issue(b, /回复没发出去（钉钉要你先授权（PAT_MEDIUM_RISK_NO_PERMISSION））/); await issue(b, /^钉钉要你先授权，全自动已暂停，先只提醒你$/); let s = await b.state(); assert.deepEqual([s.mode, s.halt!.why, s.overall.text, s.overall.tone], ['auto', 'auth', '钉钉：全自动已暂停', 'danger']); assert.deepEqual(b.dws.asked(), [''])
  answer(b.dir, other, back(other.body, '负一楼')); await see('另一条也没发', /回复没有发，因为钉钉要你先授权/); b.dws.feed(say('o2o_all', '会议室在哪', { conversation_id: 'c2' })); const two = await see('只提醒', /会议室/); assert.ok(!TAG.test(two.body)); assert.match(two.body, /「全自动」先停着，现在只提醒/); await quiet(500); assert.equal(b.dws.tries(), 1); assert.equal(pages(), n0)
  assert.match((await b.mode('auto') as { message: string }).message, /请在打开的网页里授权，好了再点「重试」/); assert.equal(pages(), n0 + 1); assert.equal((await b.state()).halt!.why, 'auth')
  b.dws.set({ send: 'down' }); assert.match((await b.mode('auto') as { message: string }).message, /没连上钉钉/); assert.equal((await b.state()).halt!.why, 'auth'); b.dws.set({ send: 'pat' }); const k = b.dws.asked().length; await b.stop(); await b.start(); await until('重开还记得', async () => (await b.state()).halt?.why === 'auth'); await quiet(500); assert.equal(b.dws.asked().length, k); assert.equal(pages(), n0 + 1)
  b.dws.set({ send: '' }); assert.deepEqual(await b.mode('auto'), { ok: true, message: '授权好了，全自动已恢复' }); await until('不停了', async () => { s = await b.state(); return !s.halt && !s.issues.some((i) => !i.endAt && /全自动已暂停/.test(i.msg)) }); b.dws.feed(say('o2o_all', '茶水间在哪', { conversation_id: 'c3' })); const three = await until('又能回了', () => b.news().find((x) => x.body.includes('茶水间'))); answer(b.dir, three, back(three.body, '三楼')); await until('发出去了', () => b.dws.sent().length === 1); assert.ok(!b.logs().includes('never-log'))
})
test('公司不让发：写明，不开网页；切到副驾驶不算停着；换回全自动、重新登录都先看一次', async () => {
  const b = await auto({ send: 'denied' }), n0 = pages(); b.dws.feed(say('o2o_all', '打印机在哪')); const one = await news(b, 1); answer(b.dir, one, back(one.body, '二楼')); await until('停了', async () => (await b.state()).halt?.why === 'denied'); assert.equal((await b.mode('auto') as { message: string }).message, '公司的钉钉不让这样做'); assert.equal(pages(), n0)
  await b.mode('copilot'); await until('不算停着', async () => !(await b.state()).halt); b.dws.set({ send: '' }); assert.equal((await b.mode('auto') as { message: string }).message, '已开启「全自动」（小甲）'); await until('不停了', async () => { const s = await b.state(); return s.mode === 'auto' && !s.halt })
  b.dws.set({ send: 'denied' }); b.dws.feed(say('o2o_all', '车位在哪', { conversation_id: 'c2' })); const two = await until('又一封', () => b.news().find((x) => x.body.includes('车位') && TAG.test(x.body))); answer(b.dir, two, back(two.body, '负一楼')); await until('又停了', async () => (await b.state()).halt?.why === 'denied'); const k = b.dws.asked().length
  assert.equal((await b.ask('login.out')).ok, true); b.dws.set({ send: '', next: 'ok', login: ME }); await b.ask('login.start'); await until('登录回来，自己看了一次，好了', async () => { const s = await b.state(); return s.mode === 'auto' && !s.halt }); assert.equal(b.dws.asked().length, k); assert.match(b.logs(), /授权好了，全自动接着做/)
})
