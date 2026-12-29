// 省内存：以前开成过的合在一个 dws 里开。一种不行，不能连累别的，也不能多去创建。
import { assert } from 'orca/testing'
import { until } from './box'
import { IM, pc, rival, say, test, type Kind } from './events-box'
import { netDown } from './help'
const ALL: Kind[] = ['dm', 'group', 'at', 'mail', 'calendar', 'stamp', 'todo', 'video'], CAL = 'user_calendar_event_changed', TODO = 'user_todo_task_create'
const on = async (b: Awaited<ReturnType<typeof pc>>, ks: Kind[]): Promise<void> => { for (const k of ks) await b.is(k, 'on') }

test('第一次一种开一个；重开以后合成两个（邮件单独），每种只多创建一次，都照样收', async () => {
  const b = await pc(); await b.open(...ALL); assert.equal(b.dws.live().length, 8); await b.stop(); assert.equal(b.dws.live().length, 0); await b.start(); await on(b, ALL); assert.equal(b.dws.live().length, 2); assert.deepEqual([IM + 'at', CAL, TODO, 'user_mail_message_created'].map((k) => b.dws.creates(k)), [2, 2, 2, 2])
  b.dws.feed(say('o2o_all', '合着也收得到')); b.dws.feed({ type: TODO, event_id: 't1', task_id: 'd1', subject: '写报告', timestamp: Date.now() }); await b.rows('messages', 1); await b.rows('todos', 1); assert.match(b.logs(), /收私聊消息、群消息、@我的消息、日历、审批、待办、会议：开始，第 1 次，7 种合着开/)
})
test('合着开的时候关掉一种：真的退掉，别的接着收，不漏', async () => {
  const b = await pc(); await b.open('dm', 'group', 'todo', 'calendar'); await b.stop(); await b.start(); await on(b, ['dm', 'todo', 'calendar']); assert.equal(b.dws.live().length, 1); await b.set('todo', false); await until('待办退掉了', () => b.dws.live().length === 1 && !b.dws.live()[0]!.includes(TODO)); await on(b, ['dm', 'calendar']); b.dws.feed(say('o2o_all', '还在收')); await b.rows('messages', 1); await b.is('todo', 'off'); assert.deepEqual((await b.state()).issues, [])
  await b.open('todo'); assert.equal(b.dws.live().length, 2); b.dws.feed({ die: true }); await until('退出以后又开了', () => b.dws.live().length === 1); await on(b, ['dm', 'todo', 'calendar'])
})
test('以前开成过的，现在公司不让收了：退回一种一个，别的都开着；下次就不拿它来合', async () => {
  const b = await pc(); await b.open('dm', 'group', 'calendar', 'todo'); await b.stop(); b.dws.set({ refuse: [CAL] }); await b.start(); await b.is('calendar', 'failed'); await on(b, ['dm', 'group', 'todo']); assert.equal(b.dws.live().length, 3); assert.match(b.logs(), /合着开没成，改成一种一个开/); assert.match((await b.row('calendar')).why, /该组织未开通此事件/)
  const n = b.dws.creates(TODO); await b.stop(); await b.start(); await on(b, ['dm', 'todo']); assert.equal(b.dws.creates(TODO), n + 1); assert.equal(b.dws.live().length, 1)
})
test('开机没网、有别的程序在收：没网时一次都不去创建，通了合着开；聊天不开，别的照样合着开', async () => {
  const b = await pc(); await b.open('dm', 'group', 'at', 'calendar', 'todo'); await b.stop(); netDown(true); await b.start(); await b.is('todo', 'failed'); assert.equal(b.dws.creates(TODO), 1); netDown(false); await on(b, ['dm', 'at', 'calendar', 'todo']); assert.deepEqual([b.dws.creates(TODO), b.dws.live().length], [2, 1])
  await b.stop(); rival(); await b.start(); await on(b, ['calendar', 'todo']); assert.equal((await b.row('dm')).why, '这台电脑上另一个程序已经在收'); assert.equal(b.dws.live().length, 1)
})
