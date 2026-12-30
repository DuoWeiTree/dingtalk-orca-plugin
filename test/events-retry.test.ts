// 个人事件，没开成以后：还试不试、什么时候试，都听 dws 的。
import { assert } from 'orca/testing'
import { HOUR, MINUTE, plan } from '../src/retry'
import { quiet, until } from './box'
import { IM, pc, test } from './events-box'
import { netDown } from './help'
const CAL = 'user_calendar_event_changed', TODO = 'user_todo_task_create', MEET = 'user_meeting_started', TASK = 'user_oa_approval_task_created'

test('试几次、隔多久：说不能试就不试；没说的 1 次；说能试的 2 次，之后一小时一次；它自己挡下的，等到点再试 1 次', () => {
  const now = 1e12, at = now + 31000, m = (retryable?: boolean, x = {}) => ({ retryable, until: at, held: false, ...x }); assert.deepEqual(plan(m(false), 0, now), { next: 0, used: 0 }); assert.deepEqual([plan(m(), 0, now), plan(m(), 1, now)], [{ next: at + 1000, used: 1 }, { next: 0, used: 1 }])
  assert.deepEqual([0, 1, 2].map((n) => plan(m(true), n, now)), [{ next: at + 1000, used: 1 }, { next: at + 1000, used: 2 }, { next: now + HOUR + 1000, used: 2 }]); assert.equal(plan(m(true, { until: now + 2 * HOUR }), 2, now).next, now + 2 * HOUR + 1000); assert.equal(plan(m(undefined, { until: 0 }), 0, now).next, now + MINUTE + 1000)
  const h = plan(m(false, { held: true }), 0, now); assert.equal(h.next, at + 1000); assert.equal(plan(m(), h.used, now).next, 0); return Promise.resolve()
})
test('三种没开通，八个都开：没开通的各试两次就停，写原因；别的只为合到一起重来过一次', async () => {
  const b = await pc({ refuse: [CAL, TASK, MEET], wait: 300 }); for (const k of ['dm', 'group', 'at', 'mail', 'calendar', 'stamp', 'todo', 'video'] as const) await b.set(k, true); for (const k of ['dm', 'group', 'at', 'mail', 'todo'] as const) await b.is(k, 'on'); await until('都停了', () => (b.logs().match(/不再自动试，等人点「重试」/g) ?? []).length >= 3 && [CAL, TASK, MEET].every((k) => b.dws.creates(k) === 2)); await quiet(2500)
  assert.deepEqual([CAL, TASK, MEET].map((k) => b.dws.creates(k)), [2, 2, 2]); for (const k of ['user_im_message_receive_group_all', 'user_im_message_receive_at', 'user_mail', TODO]) assert.ok(b.dws.creates(k) <= 3, k); await until('合到一起了', () => b.dws.live().length === 2); const r = await b.row('calendar'); assert.deepEqual([r.status, r.why, r.on], ['failed', '该组织未开通此事件', false])
})
test('一次全开，三种没开通：不是去掉一种就整批重来，前面的最多建三次', async () => {
  const b = await pc({ refuse: [CAL, TASK, MEET], wait: 300 }, {}, 'new'); await b.mode('copilot'); for (const k of ['dm', 'group', 'at', 'mail', 'todo'] as const) await b.is(k, 'on'); await until('都停了', () => [CAL, TASK, MEET].every((k) => b.dws.creates(k) === 2)); await until('合到一起了', () => b.dws.live().length === 2); await quiet(2500)
  assert.deepEqual([IM + 'o2o_all', IM + 'group_all', IM + 'at', TODO, 'user_mail_message_created'].map((k) => b.dws.creates(k)), [3, 3, 3, 2, 1]); assert.deepEqual([CAL, TASK, MEET].map((k) => b.dws.creates(k)), [2, 2, 2]); assert.match(b.logs(), /合着开没成：.*不行的是日历，去掉它。审批、待办、会议还没试到，先一种一个开，都定下来再合/)
})
test('说了不能再试：只试一次；没到时间点「重试」，不去试，写几点再试', async () => {
  const b = await pc({ refuse: [CAL], retryable: false, wait: 60 * MINUTE }); await b.set('calendar', true); const r = await b.is('calendar', 'failed'); assert.deepEqual([r.why, r.on], ['该组织未开通此事件', false]); assert.match(b.logs(), /retryable false，dws 让等 3600 秒。不再自动试/); const n = b.dws.did('event consume').length
  await b.set('calendar', true); const t = await until('写着几点', async () => { const x = await b.row('calendar'); return x.why.includes('会自动再试') && x }); assert.match(t.why, /^该组织未开通此事件，\d+:\d\d 会自动再试$/); await quiet(600); assert.deepEqual([b.dws.creates(CAL), b.dws.did('event consume').length], [1, n])
})
test('说能再试的：自动试两次，还不行就一小时一次；中间好了就开', async () => {
  const b = await pc({ refuse: [TODO], busy: true, wait: 200 }); await b.set('todo', true); await until('三次', () => b.dws.creates(TODO) === 3); const r = await until('写着几点', async () => { const x = await b.row('todo'); return /^连不上钉钉，\d+:\d\d 会自动再试$/.test(x.why) && x }); assert.equal(r.on, true); await quiet(1800); assert.equal(b.dws.creates(TODO), 3); b.dws.set({ refuse: [] }); await b.open('todo'); assert.match(b.logs(), /收待办：没开成，第 3 次，retryable true/)
})
test('开机时没网：写连不上，一次也不去试；网通了自己都打开，不用人点', async () => {
  const b = await pc(); await b.tap('todo', 'calendar'); await b.stop(); await until('都停了', () => !b.dws.live().length); netDown(true); const n = b.dws.did('event').length; await b.start(); const r = await b.is('todo', 'failed'); assert.deepEqual([r.why, r.on], ['连不上钉钉，会自动再试', true]); await b.is('calendar', 'failed'); await quiet(1000); assert.equal(b.dws.did('event').length, n)
  netDown(false); await b.is('todo', 'on'); await b.is('calendar', 'on'); assert.equal(b.dws.creates(TODO), 2); assert.match(b.logs(), /能连上了，等了 .*现在开 日历、待办/)
})
test('自己退出过、连着退：隔得越来越久；断着的时候退出，不算没开成', async () => {
  const b = await pc(); await b.open('todo'); b.dws.feed({ say: 'reconnecting' }); await b.is('todo', 'opening'); b.dws.feed({ die: true }); await until('又开了', () => b.dws.creates(TODO) === 2); await b.is('todo', 'on'); b.dws.feed({ die: true }); const r = await b.is('todo', 'failed'); assert.equal(r.why, '连不上钉钉，会自动再试'); assert.match(b.logs(), /收着的时候退出了，30 秒后重新开，连续第 2 次/); assert.ok(!/没开成，第/.test(b.logs()))
})
test('安静久了 dws 报「空闲」：还是正常接收，不写最近问题；真断了才写', async () => {
  const b = await pc(); await b.open('todo'); b.dws.feed({ say: 'idle' }); await quiet(800); assert.equal((await b.row('todo')).status, 'on'); assert.deepEqual((await b.state()).issues, []); assert.ok(!/断了，dws 在重连/.test(b.logs()))
  b.dws.feed({ say: 'reconnecting' }); await b.is('todo', 'opening'); b.dws.feed({ say: 'idle' }); await b.is('todo', 'on')
})
