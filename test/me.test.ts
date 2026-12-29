// 分清哪些是主人自己发的：自己发的不交给 bot，认编号不猜，存错的自己改过来，没认准时全自动不发。
import { assert } from 'orca/testing'
import { quiet, until } from './box'
import { ME, MY, type Plan } from './dws'
import { FAST, news, old, pc, say, silent, sql, test } from './events-box'
import { answer } from './help'
const TAG = /\[\[DINGTALK-REPLY-\w+\]\]/, ROBOT = 'robot-never-log', now = (): string => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
const my = (text: string, x = {}) => say('o2o_all', text, { sender: ME.user_name, sender_open_dingtalk_id: MY, ...x }), robot = (id: string) => ({ openMessageId: id, senderOpenDingTalkId: ROBOT, sender: '群里的机器人', senderType: 'robot', sendType: 'robot', createTime: now(), messageAiSendFlag: 'DWS' })
type Box = Awaited<ReturnType<typeof pc>>
const meta = (b: Box, k: string): unknown => b.sql(`SELECT v FROM meta WHERE k='${k}'`)[0]?.v, known = (b: Box) => until('认准了', () => meta(b, 'me') === MY && meta(b, 'me.ok') === '1'), clean = (b: Box): void => { for (const w of [MY, ROBOT, 'mobile-never-log', ME.user_id]) assert.ok(!b.logs().includes(w), w) }
const auto = async (plan: Plan = {}): Promise<Box> => { const b = await pc(plan, FAST, 'auto'); await b.open('dm', 'group'); return b }, halt = async (b: Box) => (await b.state()).halt?.why

test('一登录就问钉钉「我是谁」；主人自己发的单聊、群消息都不交，别人的照交；同名的同事也照交', async () => {
  const b = await pc({}, FAST); await b.open('dm', 'group'); await known(b); b.dws.feed(my('我自己发出去的')); b.dws.feed({ ...my('我在群里说的'), type: 'user_im_message_receive_group_all' }); b.dws.feed(say('o2o_all', '同名同事发的', { sender: ME.user_name, sender_open_dingtalk_id: 'open-same', conversation_id: 'c-same' }))
  const one = await news(b, 1); assert.match(one.body, /同名同事发的/); await quiet(1500); assert.equal(b.news().length, 1); assert.ok(!b.news().some((x) => /我自己发出去的|我在群里说的/.test(x.body))); assert.equal(b.logs().split('不交给 bot：主人自己发的').length, 5); assert.equal(b.dws.did('contact user get-by-open').length, 0); clean(b); silent(b)
})
test('旧库里存成了群机器人的编号：升级后自己改过来；机器人的话照交，主人的不交；对一遍不再把机器人发的算成主人的', async () => {
  const b = await pc({}, FAST); await b.stop(); sql(`DELETE FROM meta WHERE k IN ('me','me.ok'); INSERT INTO meta(k,v) VALUES('me','${ROBOT}')`)
  b.dws.set({ own: [robot('r1'), robot('r2'), { openMessageId: 'o1', senderOpenDingTalkId: MY, createTime: now(), title: '李四', messageAiSendFlag: 'DWS' }] }); await b.start(); await known(b); assert.match(b.logs(), /存着的主人编号不对，已经换掉/); await b.open('dm', 'at')
  b.dws.feed(my('我自己发出去的')); b.dws.feed(say('at', '机器人在群里说的', { sender: '群里的机器人', sender_open_dingtalk_id: ROBOT })); const one = await until('机器人说的交了', () => b.news().find((x) => /机器人在群里说的/.test(x.body)), 20000); answer(b.dir, one, '好了')
  await until('只说主人那一条', async () => (await b.state()).issues.some((i) => /有 1 条带 AI 标记的消息用你的名义发出去了/.test(i.msg)), 40000); assert.match(b.logs(), /回来 3 条，有 2 条是别人或机器人发的，不算/); assert.ok(!b.news().some((x) => x.body.includes('我自己发出去的'))); clean(b)
})
test('「我是谁」没给编号：存着的机器人编号反查不过，清掉；查回来的全是机器人发的也不认；先按名字拦；主人发一条就认准', async () => {
  const b = await pc({ self: 'none', own: [robot('r1')] }, FAST); await b.stop(); sql(`DELETE FROM meta WHERE k IN ('me','me.ok'); INSERT INTO meta(k,v) VALUES('me','${ROBOT}')`); await b.start(); await until('清掉了', () => /存着的主人编号不对，已经清掉/.test(b.logs())); assert.equal(meta(b, 'me'), undefined); await b.open('dm')
  b.dws.set({ people: { 'open-same': 'staff-2' } }); b.dws.feed(my('同名的先来一条', { sender_open_dingtalk_id: 'open-same' })); await until('反查过，不是', () => /反查一个编号是不是主人：.*是别人/.test(b.logs())); assert.equal(meta(b, 'me'), undefined); assert.match(b.logs(), /编号还没认准，按名字拦的/)
  b.dws.set({ people: { 'open-same': 'staff-2', [MY]: ME.user_id } }); b.dws.feed(my('我自己发出去的')); await known(b); b.dws.feed(say('o2o_all', '别人发的')); const one = await news(b, 1); assert.match(one.body, /别人发的/); assert.ok(!/我自己发出去的|同名的先来/.test(one.body)); clean(b); silent(b)
})
test('给的是别人、连不上钉钉：都不认，不猜；认准过的连不上时先照用', async () => {
  const b = await pc({ self: 'other', noPeople: true }, FAST); await b.open('dm'); await until('说没认准', () => /给的不是登录的人/.test(b.logs()) && /还没认准主人的编号，先按名字认，1 分钟后再认/.test(b.logs())); b.dws.feed(my('我自己发出去的')); await until('按名字拦了', () => /按名字拦的/.test(b.logs())); await quiet(1500); assert.deepEqual(b.news(), []); assert.equal(meta(b, 'me'), undefined); await b.stop()
  b.dws.set({ self: '' }); await b.start(); await known(b); await b.stop(); b.dws.set({ self: 'down' }); await b.start(); await until('先照用', () => /这次没核对成，先照用，1 分钟后再认：.*i\/o timeout/.test(b.logs())); assert.equal(meta(b, 'me'), MY); clean(b); silent(b)
})
test('全自动：主人自己发的不触发；插件替主人发的推回来也不触发；主人已经回过的就不回', async () => {
  const b = await auto(); await known(b); b.dws.feed(my('我自己发出去的', { conversation_id: 'c0' })); await quiet(1800); assert.deepEqual(b.news(), [])
  b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await news(b, 1); answer(b.dir, one, `${TAG.exec(one.body)![0]}\n三楼`); await until('回了', () => b.dws.sent().length === 1); assert.equal(b.dws.sent()[0]!.to, 'open-never-log'); await until('自己发的推回来了', () => /不交给 bot：主人自己发的/.test(b.logs()) && b.sql("SELECT * FROM messages WHERE text='三楼'").length); await quiet(1800); assert.equal(b.news().length, 1)
  b.dws.feed(say('o2o_all', '投影仪在哪', { conversation_id: 'c2' })); b.dws.feed(my('在二楼', { conversation_id: 'c2', event_time: Date.now() + 5 })); const two = await news(b, 2); answer(b.dir, two, `${TAG.exec(two.body)![0]}\n三楼`); await until('没发', () => /bot 写的回复没有发：主人自己已经在这个会话里说话了/.test(b.logs())); assert.equal(b.dws.tries(), 1); clean(b)
})
test('全自动没认准主人的编号：停着，只提醒，不发；点重试认一次；认准了自己恢复', async () => {
  const b = await auto({ self: 'down', noPeople: true }); await until('停着', async () => await halt(b) === 'self'); let s = await b.state(); assert.deepEqual([s.mode, s.overall.text, s.overall.tone], ['auto', '钉钉：全自动已暂停', 'danger']); assert.ok(s.issues.some((i) => !i.endAt && i.msg === '还没认准哪些消息是你自己发的，全自动已暂停，先只提醒你'))
  b.dws.feed(say('o2o_all', '会议室在几楼')); const one = await news(b, 1); assert.ok(!TAG.test(one.body)); assert.match(one.body, /「全自动」先停着，现在只提醒/); answer(b.dir, one, '好了'); assert.deepEqual(await b.mode('auto'), { ok: true, message: '还没认准哪些消息是你自己发的，会接着认' }); assert.equal(await halt(b), 'self'); assert.equal(b.dws.tries(), 0)
  b.dws.set({ noPeople: false }); b.dws.feed(my('我自己发出去的')); await known(b); await until('自己恢复', async () => { s = await b.state(); return !s.halt && !s.issues.some((i) => !i.endAt && /全自动已暂停/.test(i.msg)) }); b.dws.feed(say('o2o_all', '打印机在哪', { conversation_id: 'c2' })); const two = await until('又能回了', () => b.news().find((x) => /打印机/.test(x.body))); assert.match(two.body, TAG)
  await b.stop(); sql("DELETE FROM meta WHERE k IN ('me','me.ok')"); b.dws.set({ self: 'down', noPeople: true }); await b.start(); await until('又停着', async () => await halt(b) === 'self'); b.dws.set({ self: '', noPeople: false }); assert.deepEqual(await b.mode('auto'), { ok: true, message: '认准了，全自动已恢复' }); await until('不停了', async () => !await halt(b)); clean(b)
})
test('升级前已经排着、其实是主人自己发的：认准后去掉，不交', async () => {
  const b = await pc({ history: [old('h1', '别人说的')] }, FAST); await b.stop(); sql(`INSERT INTO messages(id,at,conversation_id,sender_id,sender,text) VALUES('q1',${Date.now()},'c9','${MY}','${ME.user_name}','排着的自己的'); INSERT INTO pending(id,kind,object,conversation_id,came,late,note) VALUES('chat:q1','dm','q1','c9',${Date.now()},0,''); DELETE FROM meta WHERE k IN ('me','me.ok')`)
  await b.start(); await until('去掉了', () => /有 1 条是主人自己发的，不交了/.test(b.logs())); await quiet(1500); assert.deepEqual(b.news(), []); clean(b); silent(b)
})
