// 登录着几家时，同一件事只提醒一次。「谁带着 AI 标记用主人的名义发了」这一类不再报，以前留下的收干净。顺带看版本号从哪来。
import { assert } from 'orca/testing'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { quiet, until } from './box'
import { ME, TWO, type Plan } from './dws'
import { dirOf, FAST, pc, say, test } from './events-box'
import { answer, tmp } from './help'
type Pc = Awaited<ReturnType<typeof pc>>
const HOUR = 3600000
const on = (b: Pc, org: string) => until(`${org} 在收`, async () => (await b.state()).companies.find((x) => x.org === org)?.state === 'on')
const two = async (plan: Plan = {}): Promise<Pc> => { const b = await pc({ in: [TWO, ME], ...plan }, FAST, 'new'); await b.mode('copilot'); await on(b, '假公司'); await on(b, '第二公司'); return b }
const own = (id: string, at: number, title: string) => ({ openMessageId: id, conv: 'c-own', title, senderOpenDingTalkId: 'me-open', content: '内容不进日志', createTime: new Date(at + 8 * HOUR).toISOString().slice(0, 19).replace('T', ' '), messageAiSendFlag: 'DWS' })
const both = (b: Pc, q: string): number => b.sql(q).length + b.sql(q, TWO).length

test('用主人名义发出去带 AI 标记、不是插件发的：两家都不提醒，面板上没有，也不再去钉钉查', async () => {
  const b = await two(); b.dws.set({ own: [own('ai-1', Date.now(), '张三')] }); await quiet(23000) // 以前是开始 20 秒后去查
  assert.equal(b.news().length, 0); assert.ok(!(await b.state()).issues.some((i) => /AI 标记/.test(i.msg))); assert.equal(both(b, 'SELECT * FROM pending'), 0); assert.deepEqual(b.dws.calls().filter((l) => /search-advanced|list-by-ids|query-send-status/.test(l)), [])
})
test('升级上来，两家都留着旧的：没交的不再交，面板和最近问题里都没有；别的提醒照交，别的问题还在；日志写清了几条', async () => {
  const b = await two(); await b.stop(); const at = Date.now(), old = '10:01 有一条带 AI 标记的消息，用你的名义发到了「张三」，不是插件发的'
  for (const [w, n] of [[ME, 51], [TWO, 19]] as const) { const db = new DatabaseSync(path.join(dirOf(w), 'inbox.db')), put = db.prepare('INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)'), row = db.prepare("INSERT INTO pending(id,kind,object,conversation_id,came,late,note,taken) VALUES(?,'alert',?,'',?,0,?,?)"); put.run('alert', JSON.stringify({ at, n })); put.run('began', String(at - HOUR)); put.run('audited', String(at - HOUR)); put.run('seen', '["o1"]'); row.run('alert:o1', 'o1', at, old, 0); row.run('alert:o2', 'o2', at, old.replace('发到了「张三」', '发出去了'), 1); if (n === 19) row.run('alert:left.1', 'left.1', at, '刚才停下全自动时，还没回完的有：李四', 0); db.close() }
  const f = path.join(b.root, 'issues.json'), i = (key: string, msg: string, endAt = 0) => ({ key, source: '副驾驶', level: 'warning', badge: '请看一下', msg, act: '', botId: '', id: '', at, endAt }); writeFileSync(f, JSON.stringify([i(`c:u.pilot.alert.${at}`, '「第二公司」有 19 条带 AI 标记的消息用你的名义发出去了，不是插件发的'), i(`pilot.alert.${at - 5}`, '有 51 条带 AI 标记的消息用你的名义发出去了，不是插件发的', at), i('别的', '别的问题', at)]))
  await b.start(); await on(b, '假公司'); await on(b, '第二公司'); await until('别的提醒照交', () => b.news().some((x) => x.body.includes('还没回完的有：李四'))); await quiet(3000); const msgs = (await b.state()).issues.map((x) => x.msg); assert.ok(msgs.includes('别的问题')); assert.ok(!msgs.some((m) => /AI 标记/.test(m)), msgs.join()); assert.ok(!b.news().some((x) => /不是插件发的/.test(x.body))); assert.ok(!/AI 标记/.test(readFileSync(f, 'utf8')))
  assert.match(b.logs(), /〔假公司〕清掉以前留下的「带 AI 标记」提醒：没交的 2 条，面板上写着的 51 条/); assert.match(b.logs(), /〔第二公司〕清掉以前留下的「带 AI 标记」提醒：没交的 2 条，面板上写着的 19 条/); assert.match(b.logs(), /最近的问题里，以前留下的「带 AI 标记」那几行去掉了：2 行/); assert.equal(both(b, "SELECT * FROM meta WHERE k IN ('alert','seen','began','audited')"), 0)
})
test('同一个审批、会议、日程、待办、邮件从两家各来一次：两家都存，只提醒一次；它又变了，再提醒一次', async () => {
  const b = await two(), t = Date.now(); let n = 0; const e = (type: string, x: object, at = t) => { for (const w of [ME, TWO]) b.dws.feed({ type: `user_${type}`, event_id: `x${++n}`, biz_id: `b${n}`, timestamp: at + n, event_time: at + n, ...x }, w) }
  e('oa_approval_instance_started', { process_instance_id: 'p1', title: '报销单', status: 'RUNNING' }); e('meeting_invited', { room_id: 'r1', title: '周会', status: 'OPEN' }); e('calendar_event_changed', { calendar_event_id: 'c1', calendar_id: 'primary', change_type: 'eventCreated' }); e('todo_task_create', { task_id: 'd1', subject: '写周报', status_stage: 0 }); e('mail_message_created', { message_id: 'm1', email: 'me' })
  b.dws.feed({ type: 'user_mail_message_created', event_id: 'late1', biz_id: 'late1', timestamp: t, event_time: t, message_id: 'm2', email: 'me' }, ME); b.dws.feed({ type: 'user_mail_message_created', event_id: 'late2', biz_id: 'late2', timestamp: t, event_time: t + 600000, message_id: 'm2', email: 'me' }, TWO)
  for (const s of ['approvals', 'meetings', 'schedules', 'todos', 'mails']) await until(`${s} 两家都存了`, () => both(b, `SELECT * FROM ${s}`) === (s === 'mails' ? 4 : 2)); const got = (re: RegExp) => b.news().filter((x) => re.test(x.body)); const done = new Set<string>(), read = (): void => { for (const x of b.news()) if (!done.has(x.body)) { done.add(x.body); answer(b.dir, x, '好了') } }; await until('审批和会议', () => { read(); return got(/报销单/).length && got(/周会/).length }); read(); await quiet(3000)
  assert.deepEqual([got(/报销单/).length, got(/周会/).length], [1, 1]); for (const k of ['calendar', 'todo', 'mail']) assert.equal(both(b, `SELECT * FROM pending WHERE kind='${k}'`), k === 'mail' ? 2 : 1, k); assert.match(b.logs(), /审批：同一件事「(假公司|第二公司)」已经提醒了，存下，不再提醒/)
  e('oa_approval_instance_finished', { process_instance_id: 'p1', title: '报销单', status: 'COMPLETED', result: 'agree' }, t + 5000); await until('变了再说', () => got(/COMPLETED/).length); await quiet(3000); assert.equal(got(/COMPLETED/).length, 1); assert.ok(!b.logs().includes('报销单'))
})
test('同一家连着变两次算两件；隔得久的、别的对象、别的变化都不算同一件', async () => {
  const { createOnce } = await import('../src/once'), o = createOnce(), T = 1_000_000
  assert.deepEqual([o.first('a', 'x', T), o.first('b', 'x', T + 300), o.first('a', 'x', T + 5000), o.first('b', 'x', T + 5300)], ['', 'a', '', 'a'], '两家各来两次')
  assert.deepEqual([o.first('a', 'y', T), o.first('a', 'y', T + 1000), o.first('b', 'y', T), o.first('b', 'y', T + 1000), o.first('c', 'y', T)], ['', '', 'a', 'a', 'a'], '先来完一家的'); assert.deepEqual([o.first('a', 'z', T), o.first('b', 'z', T + 120000), o.first('b', 'w', T)], ['', '', ''])
})
test('主人自己发的，两家都存着，都不交给 bot', async () => {
  const b = await two(); b.dws.feed(say('o2o_all', '主人说的', { message_id: 'z1', sender: '小测', sender_open_dingtalk_id: 'me-open' })); await until('两边都有', () => both(b, 'SELECT * FROM messages') === 2); await quiet(2500); assert.equal(b.news().length, 0); assert.equal(both(b, 'SELECT * FROM pending'), 0)
})
test('版本号从 orca-plugin.json 里读，界面拿到的、启动日志里写的都是它', async () => {
  const v = (JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as { version: string }).version, b = await pc(); assert.equal((await b.state()).version, v); assert.ok(b.logs().includes(`插件启动：${v}，`))
})
test('版本号读不到：是空的，不写猜的；日志写明读的哪个文件、为什么', async () => {
  const { readVersion } = await import('../src/manifest'), d = tmp(), f = path.join(d, 'orca-plugin.json'), said: string[] = [], read = (): string => { said.length = 0; return readVersion(f, { say: (s: string) => { said.push(s) } }) }
  assert.equal(read(), ''); assert.match(said.join(), /版本号没读到.*orca-plugin\.json：.*ENOENT/); for (const [text, why] of [['{坏的', /JSON/], ['{}', /里面没有 version/], ['{"version":7}', /version 不是一段字/], ['{"version":" "}', /version 不是一段字/], ['null', /里面没有 version/]] as const) { writeFileSync(f, text); assert.equal(read(), '', text); assert.equal(said.length, 1); assert.ok(said[0]!.includes(f)); assert.match(said[0]!, why) }
  writeFileSync(f, '{"version":"1.2.3"}'); assert.equal(read(), '1.2.3'); assert.deepEqual(said, [])
})
