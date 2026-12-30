// 省内存：能合在一个 dws 里开的都合着开；分开开着的，都开成了再合起来。一种不行，不能连累别的，也不能多去创建。
import { assert } from 'orca/testing'
import { quiet, until } from './box'
import { FAST, IM, news, old, pc, rival, say, test, type Kind } from './events-box'
import { netDown } from './help'
const ALL: Kind[] = ['dm', 'group', 'at', 'mail', 'calendar', 'stamp', 'todo', 'video'], CAL = 'user_calendar_event_changed', TODO = 'user_todo_task_create'
const on = async (b: Awaited<ReturnType<typeof pc>>, ks: Kind[]): Promise<void> => { for (const k of ks) await b.is(k, 'on') }

test('头一次点开始就合成两个（邮件单独），每种只创建一次；重开也是；都照样收', async () => {
  const b = await pc({}, {}, 'new'); assert.equal((await b.mode('copilot') as { ok: boolean }).ok, true); await on(b, ALL); const keys = [IM + 'at', CAL, TODO, 'user_mail_message_created']; assert.equal(b.dws.live().length, 2); assert.deepEqual(keys.map((k) => b.dws.creates(k)), [1, 1, 1, 1]); await b.stop(); assert.equal(b.dws.live().length, 0); await b.start(); await on(b, ALL); assert.equal(b.dws.live().length, 2); assert.deepEqual(keys.map((k) => b.dws.creates(k)), [2, 2, 2, 2])
  b.dws.feed(say('o2o_all', '合着也收得到')); b.dws.feed({ type: TODO, event_id: 't1', task_id: 'd1', subject: '写报告', timestamp: Date.now() }); await b.rows('messages', 1); await b.rows('todos', 1); assert.match(b.logs(), /收私聊消息、群消息、@我的消息、日历、审批、待办、会议：开始，第 1 次，7 种合着开/)
})
test('合着开的时候关掉一种：真的退掉，别的接着收，不漏', async () => {
  const b = await pc(); await b.open('dm', 'group', 'todo', 'calendar'); await b.stop(); await b.start(); await on(b, ['dm', 'todo', 'calendar']); assert.equal(b.dws.live().length, 1); await b.set('todo', false); await until('待办退掉了', () => b.dws.live().length === 1 && !b.dws.live()[0]!.includes(TODO)); await on(b, ['dm', 'calendar']); b.dws.feed(say('o2o_all', '还在收')); await b.rows('messages', 1); await b.is('todo', 'off'); assert.deepEqual((await b.state()).issues, [])
  await b.open('todo'); await until('又合起来了', () => b.dws.live().length === 1 && [TODO, CAL].every((k) => b.dws.live()[0]!.includes(k)) && b.logs().lastIndexOf('：连上了') > b.logs().lastIndexOf('：开始，第')); assert.match(b.logs(), /分在 2 个监听程序里，合成 1 个，省内存/); assert.match(b.logs(), /关掉了（关掉「待办」，别的重新合着开）/); await on(b, ['dm', 'todo', 'calendar']); b.dws.feed({ die: true }); await until('退出以后又开了', () => /自己退出了/.test(b.logs()) && b.dws.live().length === 1); await on(b, ['dm', 'todo', 'calendar'])
})
test('以前开成过的，现在公司不让收了：去掉它，别的再合着开；下次就不拿它来合', async () => {
  const b = await pc(); await b.open('dm', 'group', 'calendar', 'todo'); await b.stop(); b.dws.set({ refuse: [CAL] }); await b.start(); await b.is('calendar', 'failed'); await on(b, ['dm', 'group', 'todo']); assert.equal(b.dws.live().length, 1); assert.match(b.logs(), /合着开没成：.*不行的是日历，去掉它再合着开/); assert.match((await b.row('calendar')).why, /该组织未开通此事件/)
  const n = b.dws.creates(TODO); await b.stop(); await b.start(); await on(b, ['dm', 'todo']); assert.equal(b.dws.creates(TODO), n + 1); assert.equal(b.dws.live().length, 1)
})
test('开机没网、有别的程序在收：没网时一次都不去创建，通了合着开；聊天不开，别的照样合着开', async () => {
  const b = await pc(); await b.tap('dm', 'group', 'at', 'calendar', 'todo'); await b.stop(); netDown(true); await b.start(); await b.is('todo', 'failed'); assert.equal(b.dws.creates(TODO), 1); netDown(false); await on(b, ['dm', 'at', 'calendar', 'todo']); assert.deepEqual([b.dws.creates(TODO), b.dws.live().length], [2, 1])
  await b.stop(); rival(); await b.start(); await on(b, ['calendar', 'todo']); assert.equal((await b.row('dm')).why, '这台电脑上另一个程序已经在收'); assert.equal(b.dws.live().length, 1)
})
test('合成一个的那一下断开了，这时来的私聊从聊天记录里补回来；全自动照样回得了，只交一次', async () => {
  const b = await pc({}, FAST, 'auto'); await b.tap('dm', 'group'); assert.equal(b.dws.live().length, 2); b.dws.set({ history: [{ ...old('gap-1', '空当里问的'), singleChat: true }] })
  await until('合成一个了', () => b.dws.live().length === 1 && /合成 1 个，省内存/.test(b.logs())); const one = await news(b, 1); assert.match(one.body, /空当里问的/); assert.match(one.body, /\[\[DINGTALK-REPLY-\w+\]\]/); assert.equal(b.sql("SELECT * FROM messages WHERE id='gap-1'").length, 1); await quiet(1500); assert.equal(b.news().length, 1)
})
