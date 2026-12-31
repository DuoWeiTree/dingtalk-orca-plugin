// 个人事件，没开成以后：还试不试、什么时候试，都听 dws 的。
import { assert } from 'orca/testing'
import { HOUR, MINUTE, plan } from '../src/retry'
import { quiet, until } from './box'
import { IM, old, pc, test } from './events-box'
import { netDown } from './help'
const CAL = 'user_calendar_event_changed', TODO = 'user_todo_task_create', MEET = 'user_meeting_started', TASK = 'user_oa_approval_task_created'
/** 隔多久看一次断着的连回来没有，平时是一分钟。0 是照平时。 */
const FASTER = (ms: number): void => { process.env.DINGTALK_ORCA_STUCK_STEP = String(ms) }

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
test('钉钉到点关掉长连接，dws 自己重连好了，这时没有新事件，它报的是 degraded：也是连着，不写最近问题，断开期间的聊天照补', async () => {
  const b = await pc(); await b.tap('dm', 'todo'); await until('合到一起', () => b.dws.live().length === 1 && /补「私聊消息」/.test(b.logs())); await b.is('dm', 'on'); b.dws.set({ history: [{ ...old('h1', '断开时来的'), singleChat: true }] }); b.dws.feed({ say: 'reconnecting' }); await b.is('dm', 'opening'); b.dws.feed({ say: 'degraded' }); await b.is('dm', 'on'); await b.is('todo', 'on')
  await b.rows('messages', 1); assert.deepEqual((await b.state()).issues, []); assert.match(b.logs(), /又连上了，断了 0 秒，dws 自己重连了 1 次（degraded）/); assert.match(b.logs(), /私聊消息、待办：断了 0 秒，现在恢复了。聊天去翻记录补。待办在这段时间里的补不到/)
})
test('断了一直连不上，网络是通的：关掉重开，后台也换成新的，就好了', async () => {
  FASTER(60); try {
    const b = await pc(); await b.open('todo'); b.dws.set({ badBus: 1 }); b.dws.feed({ say: 'reconnecting' }); await until('重开了', () => /重开以后换成了新的后台：1 换成 2/.test(b.logs())); await b.is('todo', 'on'); assert.equal(b.dws.live().length, 1); assert.equal(b.dws.did('event stop --all --yes').length, 1); assert.deepEqual((await b.state()).issues.filter((x) => !x.endAt), [])
    assert.match(b.logs(), /网络是通的，dws 一直没连回来，关掉重新开，第 1 次，最多 3 次。.*后台 1，状态 reconnecting，重连过 7 次/); assert.match(b.logs(), /监听都退干净了/); await quiet(500); assert.equal(b.dws.did('event stop').length, 1); assert.ok(!/关不掉/.test(b.logs()))
  } finally { FASTER(0) }
})
test('换了也没用：最多重开三次，一次比一次隔得久，然后不再重开', async () => {
  FASTER(30); try {
    const b = await pc(); await b.open('todo'); b.dws.set({ badBus: 1, alien: true }); b.dws.feed({ say: 'reconnecting' }); await until('到头了', () => /重开过 3 次还是连不上，不再重开/.test(b.logs()), 20000); await quiet(1500)
    assert.deepEqual([...new Set(b.logs().match(/关掉重新开，第 \d 次/g))], [1, 2, 3].map((n) => `关掉重新开，第 ${n} 次`)); assert.equal(b.dws.did('event stop').length, 0); assert.match(b.logs(), /还有别的程序接在这个后台上，不去停它/); b.dws.feed({ say: 'connected' }); await b.is('todo', 'on'); assert.match(b.logs(), /重开以后接的还是原来那个后台 1/)
  } finally { FASTER(0) }
})
test('断着的时候网络不通，或者钉钉没回答：不去重开；网通了、钉钉有回答了才重开', async () => {
  FASTER(40); try {
    const b = await pc(); await b.open('todo'); const n = b.dws.creates(TODO); netDown(true); b.dws.set({ badBus: 1, noStatus: true }); b.dws.feed({ say: 'reconnecting' }); await until('看出没网', () => /断着的先不重开，网络也不通/.test(b.logs())); await quiet(600); assert.equal(b.dws.did('event status').length, 0)
    netDown(false); await until('钉钉没回答', () => /后台的情况没查成，先不重开/.test(b.logs())); assert.equal(b.dws.creates(TODO), n); assert.equal(b.dws.live().length, 1); b.dws.set({ noStatus: false }); await b.is('todo', 'on'); assert.equal(b.dws.creates(TODO), n + 1)
  } finally { netDown(false); FASTER(0) }
})
test('重开时监听退得慢：等它自己退订完，不强行结束', async () => {
  FASTER(1000); try { const b = await pc(); await b.open('todo'); b.dws.set({ badBus: 1, slowExit: 3500 }); b.dws.feed({ say: 'reconnecting' }); await until('重开了', () => /换成了新的后台/.test(b.logs()), 15000); assert.ok(!/关不掉/.test(b.logs())) } finally { FASTER(0) }
})
test('重开时监听一分钟还没退完，这时主人切回了默认：等它退完也不再开，不去停后台', async () => {
  FASTER(600); try { const b = await pc(); await b.open('todo'); b.dws.set({ badBus: 1, slowExit: 2500 }); b.dws.feed({ say: 'reconnecting' }); await until('在等', () => /监听还没退完，不强行结束，等它退完再开/.test(b.logs()), 15000); const n = b.dws.creates(TODO); await b.mode('off'); await until('不开了', () => /已经不用重开了/.test(b.logs()), 15000); await quiet(300); assert.equal(b.dws.creates(TODO), n); assert.equal(b.dws.did('event stop').length, 0); assert.ok(!/关不掉/.test(b.logs())) } finally { FASTER(0) }
})
test('重开时监听满 5 分钟还没退完：照平常的关法关掉，再接着重开；日志写明等了多久、怎么关的', async () => {
  for (const [obeys, how] of [[true, /监听关掉了，一共等了 .*：请它退才退的（SIGTERM）/], [false, /监听关掉了，一共等了 .*：强行结束的（SIGKILL）/]] as const) {
    FASTER(100); try { const b = await pc(); await b.open('todo'); const n = b.dws.creates(TODO); b.dws.set({ badBus: 1, slowExit: 60000, obeys }); b.dws.feed({ say: 'reconnecting' }); await until('关掉了', () => how.test(b.logs()), 15000); b.dws.set({ slowExit: 0 })
      await until('重开了', () => /换成了新的后台/.test(b.logs()), 15000); await b.is('todo', 'on'); assert.equal(b.dws.creates(TODO), n + 1); const t = b.logs(), at = (re: RegExp): number => { const i = t.search(re); assert.ok(i >= 0, String(re)); return i }
      assert.ok(at(/监听还没退完，不强行结束，等它退完再开，最多等/) < at(/监听还没退完，不再等，照平常的关法关掉/) && at(/不再等，照平常的关法关掉/) < at(how)); assert.equal(/关不掉，强行结束/.test(t), !obeys); await b.close() } finally { FASTER(0) }
  }
})
