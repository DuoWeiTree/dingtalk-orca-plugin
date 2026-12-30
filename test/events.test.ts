// 个人事件，开和收：打开后照样存。有别的程序在收就不开；没开通的说清楚，别的照开；去掉入会凭证。
import { assert } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { listening, rivals } from '../src/others'
import { clean, inboxRoot } from '../src/store/inbox'
import { box, quiet, until } from './box'
import { fakeDws, ME } from './dws'
import { dirOf, IM, MSG, next, pc, rival, say, test } from './events-box'
import { PROC } from './help'

test('一开始都关着，不建文件夹，不查有没有别的程序；没登录点了，说请先登录', async () => {
  const b = await pc({}, {}, 'new'); assert.deepEqual((await b.state()).events.map((e) => [e.status, e.lastAt]), Array(8).fill(['off', 0])); assert.ok(!existsSync(inboxRoot())); assert.deepEqual([b.dws.live(), (await b.state()).personal], [[], '']); await b.close()
  const c = await box({ options: { dwsCli: fakeDws().cli } }); await until('查过登录', async () => (await c.state()).login.checked); assert.deepEqual(await c.ask('event.set', { id: 'dm', on: true }), { ok: false, message: '请先登录钉钉' }); assert.equal((await c.ask('event.set', { id: 'x', on: true }) as { ok: boolean }).ok, false); assert.ok(!existsSync(inboxRoot()))
})
test('打开以后来一条存一条，不回钉钉；同一条只存一份，@ 过的记着；文件只有本人能读；日志里没有内容和编号', async () => {
  const b = await pc(); await b.tap('dm', 'group', 'at'); assert.deepEqual(b.dws.live(), [MSG[0], MSG[1], IM + 'at']); const m = say('group_all', '一句悄悄话'); b.dws.feed(m); b.dws.feed({ ...m, type: IM + 'at', event_id: 'again' }); b.dws.feed(m); b.dws.feed(say('o2o_all', '私聊一句', { conversation_id: 'conv-2', quoted_message: { content: '引用的' } }))
  await b.rows('raw', 3); const all = b.sql('SELECT text,at_me,sender,quoted FROM messages ORDER BY text'); assert.deepEqual(all, [{ text: '一句悄悄话', at_me: 1, sender: '来信人甲', quoted: null }, { text: '私聊一句', at_me: 0, sender: '来信人甲', quoted: '{"content":"引用的"}' }]); assert.deepEqual(b.sql('SELECT id,single FROM conversations ORDER BY id'), [{ id: 'conv-2', single: 1 }, { id: 'conv-never-log', single: 0 }])
  assert.ok((await until('写着最近收到', async () => { const r = await b.row('at'); return r.lastAt && r })).lastAt > Date.now() - 5000); await quiet(1500); assert.deepEqual([b.sent(), b.d.said], [[], []]) // 十五秒还没到，不交; assert.deepEqual((await b.state()).issues, [])
  for (const f of readdirSync(dirOf())) { const s = statSync(path.join(dirOf(), f)); assert.equal(s.mode & 0o777, s.isDirectory() ? 0o700 : 0o600, f) } assert.equal(statSync(dirOf()).mode & 0o777, 0o700); assert.deepEqual(JSON.parse(readFileSync(path.join(dirOf(), 'whose.json'), 'utf8')), { name: '小测', org: '假公司' }); assert.ok(!dirOf().includes(ME.user_id))
  for (const w of ['悄悄话', '私聊一句', '来信人甲', 'msg-never-log', 'conv-never-log', 'open-never-log', ME.user_id]) assert.ok(!b.logs().includes(w), `日志里有 ${w}`)
})
test('有别的程序在收：聊天那三种不开，说清楚；别的照开；它停了以后不自己去开；重试就开', async () => {
  const b = await pc(); rival(); await b.set('dm', true); const r = await b.is('dm', 'failed'); assert.deepEqual([r.why, r.on], ['这台电脑上另一个程序已经在收', false]); await b.open('todo'); assert.deepEqual(b.dws.live(), ['user_todo_task_create,user_todo_task_update,user_todo_task_delete']); assert.match(b.logs(), /有别的程序在收(钉钉消息|私聊)，进程编号 4321，先不开/); assert.ok(!b.logs().includes('--flatten')); assert.deepEqual((await b.state()).issues, [])
  rmSync(path.join(PROC, '4321'), { recursive: true }); await b.tap('dm', 'group'); assert.equal(b.dws.live().length, 3); await b.stop(); rival(); await b.start(); await b.is('todo', 'on'); const again = await b.is('dm', 'failed'); assert.equal(again.on, true); const i = (await until('最近问题里有', async () => { const s = await b.state(); return s.issues.length && s })).issues[0]!; assert.ok(['私聊', '群消息'].includes(i.source)); assert.deepEqual([i.msg, i.act], ['这台电脑上另一个程序已经在收，请关闭后再试。', 'events'])
})
test('认得出哪些是在收聊天的程序，不冤枉别的', () => {
  const yes = [`/x/bin/dws event consume ${IM}at`, `node /x/bin/dws --profile a:b event consume ${MSG[0]}`, `node /x/node_modules/dingtalk-workspace-cli/bin/dws.js event consume ${MSG[1]}`, 'dws event +listen-im --group 1', `"C:\\x\\dws.exe" event consume ${IM}group`], no = ['dws event consume user_todo_task_create', 'dws event _bus --client-id x', 'dws chat message list-all', `vim notes ${IM}at`, 'dws event status']
  for (const c of yes) assert.ok(listening(c), c); for (const c of no) assert.ok(!listening(c), c); return Promise.resolve()
})
test('公司没开通其中一种：那一行说原因，别的照样收', async () => {
  const b = await pc({ refuse: ['user_calendar_event_changed'] }); await b.open('stamp'); await b.set('calendar', true); const r = await b.is('calendar', 'failed'); assert.deepEqual([r.why, r.on], ['该组织未开通此事件，会自动再试', true]); await b.is('stamp', 'on'); assert.equal(b.dws.live().length, 1); assert.equal(b.dws.creates('user_oa_approval_task_created'), 1); assert.match(b.logs(), /收日历：没开成，第 1 次，retryable 没写，dws 让等 \d+ 秒。\d+:\d\d 自动再试/)
})
test('邮件、日程、审批、待办、会议各存一张表；会议的入会凭证不留；邮件正文和日程详情另外查；先后乱了以新的为准', async () => {
  const b = await pc(), t = Date.now(), e = (type: string, x: object) => b.dws.feed({ type: `user_${type}`, event_id: `x${next()}`, biz_id: `b${next()}`, timestamp: t, event_time: t, ...x }); await b.tap('mail', 'calendar', 'stamp', 'todo', 'video'); assert.equal(b.dws.live().length, 5); assert.ok(b.dws.did('event consume user_mail_message_created --email-uid uid-never-log').length)
  e('mail_message_created', { message_id: 'm1', email: 'me' }); e('calendar_event_changed', { calendar_event_id: 'c1', calendar_id: 'primary', change_type: 'eventCreated' }); e('meeting_invited', { room_id: 'r1', title: '周会', inviter_nick_name: '甲', invite_time: t, sdk_token: 'TOKEN-NEVER', sdk_app_id: 'APP-NEVER', sdk_app_uid: 'UID-NEVER' }); e('meeting_ended', { projection_error: 'missing_required_field:biz_id' })
  e('oa_approval_instance_finished', { process_instance_id: 'p1', title: '报销', status: 'COMPLETED', result: 'agree', event_time: t + 10 }); e('oa_approval_instance_started', { process_instance_id: 'p1', status: 'RUNNING', create_time: t }); e('todo_task_create', { task_id: 'd1', subject: '写报告', status_stage: 0, executor_ids: ['s'] }); e('todo_task_delete', { task_id: 'd1', event_time: t + 5 })
  await until('详情都查到', () => b.sql('SELECT detail FROM mails UNION ALL SELECT detail FROM schedules').filter((x) => x.detail).length === 2); assert.deepEqual([b.sql('SELECT subject FROM mails'), b.sql('SELECT title,change FROM schedules')], [[{ subject: '邮件的标题' }], [{ title: '日程的标题', change: 'eventCreated' }]]); await b.rows('raw', 8)
  assert.deepEqual([b.sql('SELECT title,status,result,created FROM approvals'), b.sql('SELECT subject,deleted FROM todos'), b.sql('SELECT title,inviter FROM meetings')], [[{ title: '报销', status: 'COMPLETED', result: 'agree', created: t }], [{ subject: '写报告', deleted: 1 }], [{ title: '周会', inviter: '甲' }]])
  await b.stop(); for (const f of readdirSync(dirOf())) if (statSync(path.join(dirOf(), f)).isFile()) for (const w of ['NEVER', 'mail-never-log', 'sdk_']) assert.ok(!readFileSync(path.join(dirOf(), f)).includes(w), `${f} 里有 ${w}`); assert.match(b.logs(), /有事件没存下来，累计 1 条/); assert.deepEqual(clean({ a: [{ sdkToken: 1, b: 2 }], accessKey: 1 }), { a: [{ b: 2 }] })
})
test('钉钉送来的字段对不上：别的照收，原文留着，入会凭证照样去掉，日志说一声', async () => {
  const b = await pc(); await b.open('calendar', 'video'); const x = { timestamp: Date.now(), event_time: Date.now() }; b.dws.feed({ ...x, type: 'user_calendar_event_changed', event_id: 'odd1', change_type: 'eventCreated' }); b.dws.feed({ ...x, type: 'user_meeting_invited', event_id: 'odd2', sdk_token: 'KEEP-OUT' }); b.dws.feed({ ...x, type: 'user_calendar_event_changed', event_id: 'fine', calendar_event_id: 'cal-ok', change_type: 'eventCreated' })
  const raw = await b.rows('raw', 3); assert.ok(raw.some((r) => String(r.id).endsWith(':odd1'))); assert.ok(!JSON.stringify(raw).includes('KEEP-OUT')); assert.deepEqual(b.sql('SELECT id FROM schedules'), [{ id: 'cal-ok' }]); assert.deepEqual(b.sql('SELECT id FROM meetings'), []); await b.close()
})
test('连不上钉钉：说连不上，自己再试，好了就开', async () => { const b = await pc({ hang: true, wait: 300 }); await b.set('todo', true); const r = await b.is('todo', 'failed'); assert.deepEqual([r.why, r.on], ['连不上钉钉，会自动再试', true]); b.dws.set({ hang: false }); await b.is('todo', 'on') })
test('别的账号在收，不算抢；同一个账号、没写、看不出来的都算；Windows 和 macOS 的写法也认得', () => {
  const me = `${ME.corp_id}:${ME.user_id}`, tail = `event consume ${IM}group_all`, no = [`node /x/dws --profile c2:u2 ${tail}`, `/x/dws ${tail} --profile=c2:u2`, `"C:\\x\\dws.exe" --profile "c2:u2" ${tail}`, `cmd.exe /d /s /c ""C:\\x\\dws.cmd" "--profile" "c2:u2" "event" "consume" "${IM}at""`, `/x y/dws --profile ${ME.corp_id}:u2 ${tail}`]
  const yes: [string, string][] = [[`dws --profile ${me} ${tail}`, '是同一个账号'], [`"C:\\x\\dws.exe" "--profile" "${me}" ${tail}`, '是同一个账号'], [`dws --profile=${me} --profile c2:u2 ${tail}`, '是同一个账号'], [`dws ${tail}`, '没写是哪个账号'], [`dws --profile 公司 ${tail}`, '看不出是哪个账号'], [`dws ${tail} --profile`, '没写是哪个账号']]
  for (const c of no) assert.deepEqual(rivals(c, me), { counts: false, why: '是别的账号' }, c); for (const [c, why] of yes) assert.deepEqual(rivals(c, me), { counts: true, why }, c); assert.equal(rivals(no[0]!, '').counts, true); return Promise.resolve()
})
test('别的账号在收的时候，聊天照样开得成；换成同一个账号就不开；日志写明每个编号算没算，不写命令', async () => {
  const b = await pc(); rival(`dws --profile c2-never-log:u2 event consume ${MSG[1]} --flatten`); await b.open('dm', 'group'); assert.match(b.logs(), /收钉钉消息的别的程序：4321 不算，是别的账号/); await b.stop()
  rival(`dws --profile ${ME.corp_id}:${ME.user_id} event consume ${MSG[1]} --flatten`); await b.start(); assert.equal((await b.is('dm', 'failed')).why, '这台电脑上另一个程序已经在收'); assert.match(b.logs(), /别的程序：4321 算，是同一个账号/); for (const w of ['--flatten', 'c2-never-log', ME.user_id]) assert.ok(!b.logs().includes(w), w)
})
test('邮箱名单在顶层、包在 result 里都认；回答里没有名单不说成没有邮箱，日志写有哪些键；真没有邮箱才说没有；地址不进日志', async () => {
  for (const boxShape of [undefined, 'result'] as const) { const b = await pc({ boxShape, boxes: ['addr-never-log@x'] }); await b.open('mail'); assert.ok(b.dws.did('event consume user_mail_message_created --email-uid uid-never-log').length); assert.match(b.logs(), /查邮箱：.*有 1 个/); assert.ok(!b.logs().includes('never-log')); await b.close() }
  const b = await pc({ boxShape: 'none' }); await b.set('mail', true); const r = await b.is('mail', 'failed'); assert.match(r.why, /^没查清有没有邮箱/); assert.match(b.logs(), /查邮箱没查清：.*mail mailbox list.*退出码 0，回答里没有邮箱名单，顶层有 success、accounts/); assert.ok(!b.logs().includes('never-log') && !/没有钉钉邮箱/.test(b.logs())); assert.equal(b.dws.creates('user_mail_message_created'), 0)
  b.dws.set({ boxShape: undefined, boxes: ['addr-never-log@x'], noSubject: true }); await b.set('mail', true); await b.is('mail', 'on'); b.dws.feed({ type: 'user_mail_message_created', event_id: `x${next()}`, biz_id: `b${next()}`, timestamp: Date.now(), event_time: Date.now(), message_id: 'm1', email: 'addr-never-log@x' }); await until('没标题留了一句', () => /邮件正文查到了，但里面没有标题：.*顶层有 success、message/.test(b.logs())); assert.ok(!b.logs().includes('never-log')); await b.close()
  const c = await pc({ boxes: [] }); await c.set('mail', true); assert.equal((await c.is('mail', 'failed')).why, '没有钉钉邮箱')
})
test('邮件按邮箱账号收，发到别名的也收得到，正文按事件里的地址取；没有账号编号就按地址收；旧的 dws 不认这个参数只退回一次；别的失败不换写法；地址和编号都不进日志', async () => {
  const MAIL = 'user_mail_message_created', ran = (b: { dws: { did(w: string): string[] } }): string[] => b.dws.did(`event consume ${MAIL}`).map((l) => l.match(/--email(?:-uid)? \S+/)?.[0] ?? '没写'), UID = '--email-uid uid-never-log', ADDR = '--email addr-never-log@x', boxes = ['addr-never-log@x']
  const a = await pc({ boxes }); await a.open('mail'); a.dws.feed({ type: MAIL, event_id: `x${next()}`, biz_id: `b${next()}`, timestamp: Date.now(), event_time: Date.now(), message_id: 'm1', email: 'alias-never-log@x', email_uid: 'uid-never-log' })
  await until('正文取到了', () => a.sql('SELECT subject FROM mails')[0]?.subject === '邮件的标题'); assert.ok(a.dws.did('mail message get --email alias-never-log@x --id m1').length); assert.deepEqual(ran(a), [UID]); assert.ok(!a.logs().includes('never-log')); await a.close()
  const b = await pc({ boxes, noUid: true }); await b.open('mail'); assert.deepEqual(ran(b), [ADDR]); assert.match(b.logs(), /邮箱名单里没有 emailUid，改成按邮箱地址收/); assert.ok(!b.logs().includes('never-log')); await b.close()
  const c = await pc({ boxes, oldMail: true }); await c.open('mail'); assert.deepEqual(ran(c), [UID, ADDR]); await c.set('mail', false); await c.is('mail', 'off'); await c.open('mail'); assert.deepEqual(ran(c), [UID, ADDR, ADDR]); assert.equal(c.logs().match(/dws 不认 --email-uid/g)?.length, 2, '日志有两份，各一句'); assert.ok(!c.logs().includes('never-log')); await c.close()
  const d = await pc({ boxes, refuse: [MAIL], retryable: false }); await d.set('mail', true); await d.is('mail', 'failed'); assert.deepEqual(ran(d), [UID]); assert.ok(!/改成按邮箱地址收/.test(d.logs()) && !d.logs().includes('never-log'))
})
