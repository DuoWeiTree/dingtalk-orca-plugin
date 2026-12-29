// bot 来查：用真的 curl，照小技能里写的办法问。查得准、只取新的、不给凭证、不留词和内容；没有的说清楚去用 dws。
import { assert } from 'orca/testing'
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { answer, read } from '../src/query'
import { createSkill, SKILL, skillText } from '../src/skill'
import { beijing } from '../src/store/inbox'
import { box, until } from './box'
import { fakeDws } from './dws'
import { next, old, pc, say, test } from './events-box'
import { tmp } from './help'
type Item = Record<string, unknown> & { text: string }
type Reply = { ok: boolean; why?: string; tip?: string; me: string; count: number; items: Item[]; more: boolean; page?: string; mark: string; tips?: string[] }
const curl = (conf: string, x: Record<string, string>, more: string[] = []) => new Promise<{ code: number; out: string }>((ok) => { execFile('curl', ['-K', conf, ...more, ...Object.entries(x).flatMap(([k, v]) => ['--data-urlencode', `${k}=${v}`])], (e, out) => ok({ code: Number(e?.code ?? 0), out })) })
const asks = (root: string) => async (x: Record<string, string>): Promise<Reply> => JSON.parse((await curl(path.join(root, 'ask.conf'), x)).out) as Reply
const texts = (r: Reply): string[] => r.items.map((x) => x.text)
/** 文件里写着的地址和口令。 */
const inside = (root: string): { url: string; key: string } => { const s = readFileSync(path.join(root, 'ask.conf'), 'utf8'); return { url: s.match(/url = "(.+)"/)![1]!, key: s.match(/x-key: (.+)"/)![1]! } }

test('按人、按群加时间、按词查聊天；两个字的词也查得到；再问一次只给新的；日志里没有词和内容', async () => {
  const b = await pc(), ask = asks(b.root), from = (sender: string, id: string, x = {}) => ({ sender, sender_open_dingtalk_id: id, ...x }); await b.open('dm', 'group')
  b.dws.feed(say('o2o_all', '盘点表明天给您', from('张小三', 'z3', { conversation_id: 'c-z3', event_time: Date.now() - 3000 }))); b.dws.feed(say('group_all', '群里说一句，盘点先停', from('张小三', 'z3', { event_time: Date.now() - 2000 }))); b.dws.feed(say('group_all', '100% 没问题', from('李小四', 'l4', { event_time: Date.now() - 1000 }))); await b.rows('messages', 3); await until('查到群名', () => b.sql("SELECT 1 FROM conversations WHERE title='项目群'").length)
  const r = await ask({ kind: 'chats', person: '张小三', from: beijing(Date.now()).slice(0, 10) }); assert.deepEqual([r.ok, r.me, r.more, texts(r), r.items.map((x) => x.chat)], [true, '小测', false, ['盘点表明天给您', '群里说一句，盘点先停'], ['和「张小三」的单聊', '群「项目群」']])
  assert.deepEqual(texts(await ask({ kind: 'chats', group: '项目', word: '盘点' })), ['群里说一句，盘点先停']); assert.deepEqual(texts(await ask({ kind: 'chats', word: '0%' })), ['100% 没问题']); assert.deepEqual(texts(await ask({ kind: 'chats', word: '%' })), ['100% 没问题']); assert.deepEqual(texts(await ask({ kind: 'chats', to: '2020-01-01' })), [])
  const none = await ask({ kind: 'chats', person: '王老五' }); assert.deepEqual([none.count, none.tips?.[0]], [0, '本机没有存过和这个名字有关的聊天。换个写法再问，或者用 dws 查'])
  assert.deepEqual(texts(await ask({ kind: 'chats', person: '张小三', since: r.mark })), []); b.dws.feed(say('o2o_all', '改成后天', from('张小三', 'z3', { conversation_id: 'c-z3', event_time: Date.now() - 60000 }))); await b.rows('messages', 4) // 晚到的，时间比上次问的还早
  const again = await ask({ kind: 'chats', person: '张小三', since: r.mark }); assert.deepEqual(texts(again), ['改成后天']); assert.deepEqual(texts(await ask({ kind: 'chats', since: again.mark })), [])
  const logs = b.logs(); assert.match(logs, /查询口：查聊天，给了 2 条，[\d.]+ms/); assert.match(logs, /给了 1 条，只要新的/); for (const w of ['盘点', '张小三', '王老五', '项目群', inside(b.root).key]) assert.ok(!logs.includes(w), `日志里有 ${w}`)
})
test('一次有上限，能一页一页往前翻，翻的时候来了新的也不乱', async () => {
  const b = await pc(), ask = asks(b.root), t = Date.now(); await b.open('dm', 'group'); for (let i = 0; i < 7; i++) b.dws.feed(say('o2o_all', `第${i}句`, { event_time: t - 10000 + i })); await b.rows('messages', 7)
  const a = await ask({ kind: 'chats', limit: '3' }); assert.deepEqual([texts(a), a.more], [['第4句', '第5句', '第6句'], true]); b.dws.feed(say('o2o_all', '新来的')); await b.rows('messages', 8); const c = await ask({ kind: 'chats', limit: '3', page: a.page! }), d = await ask({ kind: 'chats', limit: '3', page: c.page! }); assert.deepEqual([texts(c), texts(d), d.more, d.page], [['第1句', '第2句', '第3句'], ['第0句'], false, undefined])
  assert.deepEqual(texts(await ask({ kind: 'chats', since: d.mark })), ['新来的']); b.dws.feed(say('o2o_all', '长'.repeat(5000))); await b.rows('messages', 9); assert.match(texts(await ask({ kind: 'chats', limit: '1' }))[0]!, /^长{3000}……（太长，一共 5000 字，只给了前面的）$/)
  for (const [x, why] of [[{ kind: 'chats', limit: '201' }, /1 到 200/], [{ kind: 'x' }, /chats（聊天）/], [{}, /kind 要写/], [{ kind: 'chats', from: '昨天' }, /北京时间/], [{ kind: 'mails', person: '甲' }, /请用 word/], [{ kind: 'chats', sql: '1' }, /没有「sql」这个条件/], [{ kind: 'chats', since: 'zz-1' }, /去掉它重新问/], [{ kind: 'chats', since: 'x' }, /照抄/]] as [Record<string, string>, RegExp][]) { const r = await ask(x); assert.equal(r.ok, false); assert.match(r.why!, why) }
})
test('邮件、日程、审批、待办、会议都能查；入会凭证、会议号、网址里的口令都不给', async () => {
  const b = await pc(), ask = asks(b.root), t = Date.now(), e = (type: string, x: object) => b.dws.feed({ type: `user_${type}`, event_id: `q${next()}`, biz_id: `q${next()}`, timestamp: t, event_time: t, ...x }); await b.open('dm', 'group', 'mail', 'calendar', 'stamp', 'todo', 'video')
  e('mail_message_created', { message_id: 'm1', email: 'me' }); e('calendar_event_changed', { calendar_event_id: 'c1', calendar_id: 'primary', change_type: 'eventCreated' }); e('meeting_invited', { room_id: 'r1', room_code: 'ROOM-NEVER', title: '周会', inviter_nick_name: '甲', invite_time: t, sdk_token: 'TOKEN-NEVER' }); e('oa_approval_instance_finished', { process_instance_id: 'p1', title: '报销单', status: 'COMPLETED', result: 'agree' }); e('todo_task_create', { task_id: 'd1', subject: '写报告', status_stage: 0 })
  b.dws.feed(say('o2o_all', '开会：https://x.test/j?roomToken=URL-NEVER&a=1 会议密码：PW-NEVER')); await until('详情都查到', () => b.sql('SELECT detail FROM mails UNION ALL SELECT detail FROM schedules').filter((x) => x.detail).length === 2); await b.rows('meetings', 1); await b.rows('todos', 1); await b.rows('approvals', 1); await b.rows('messages', 1)
  const all = await Promise.all((['mails', 'schedules', 'approvals', 'todos', 'meetings', 'chats'] as const).map((kind) => ask({ kind }))), [m, s, a, d, v, c] = all as [Reply, Reply, Reply, Reply, Reply, Reply]; assert.deepEqual([m.items[0]!.subject, s.items[0]!.title, a.items[0]!.title, a.items[0]!.result, d.items[0]!.title, v.items[0]!.title, v.items[0]!.inviter], ['邮件的标题', '日程的标题', '报销单', 'agree', '写报告', '周会', '甲'])
  assert.match(JSON.stringify(m.items[0]), /邮件的正文/); assert.ok(m.tips!.some((x) => x.includes('用 dws 查'))); assert.equal(texts(c)[0], '开会：https://x.test/j?roomToken=***&a=1 会议密码：***'); const said = JSON.stringify(all); for (const w of ['NEVER', 'mail-never-log', 'sdk', 'token"']) assert.ok(!said.includes(w), w)
  assert.equal((await ask({ kind: 'mails', word: '正文' })).count, 1); assert.equal((await ask({ kind: 'mails', word: '正文 没有的' })).count, 0); e('todo_task_update', { task_id: 'd1', subject: '改过的报告', event_time: t + 5 }); await until('改了', () => b.sql("SELECT 1 FROM todos WHERE subject LIKE '改过%'").length); assert.deepEqual((await ask({ kind: 'todos', since: d.mark })).items.map((x) => x.title), ['改过的报告'])
})
test('没登录、一个都没开、这一类没开、只开了 @我：都说清楚该用 dws', async () => {
  const c = await box({ options: { dwsCli: fakeDws().cli } }); await until('查过登录', async () => (await c.state()).login.checked); assert.ok(!existsSync(path.join(c.root, 'ask.conf'))); await c.close(); const none = (who: boolean) => answer(read('kind=chats'), { who, any: false, on: false, box: null } as never).body as Reply; assert.deepEqual([none(false).why, none(true).why], ['这台电脑还没登录钉钉', '主人没有在监听，本机不收']); assert.match(none(false).tip!, /请改用 dws 查/)
  const b = await pc(), ask = asks(b.root); assert.ok(!existsSync(path.join(b.root, 'ask.conf'))); await b.open('at'); await until('查询口开了', () => existsSync(path.join(b.root, 'ask.conf'))); const m = await ask({ kind: 'mails' }), a = await ask({ kind: 'chats' }); assert.deepEqual([m.ok, m.why], [false, '主人没有打开收「邮件」的开关，本机没有']); assert.equal(a.ok, true); assert.ok(a.tips!.some((t) => t.includes('只开了「@我的消息」'))); assert.ok(a.tips!.some((t) => /本机从 .+ 开始收，更早的不全/.test(t)))
})
test('只有本人能读那个文件；网页、口令不对、想改的都挡住；重启就换新；停了文件就没了', async () => {
  const b = await pc(), f = path.join(b.root, 'ask.conf'); await b.open('todo'); await until('查询口开了', () => existsSync(f)); const { url, key } = inside(b.root), hit = (headers: Record<string, string>, method = 'GET', at = '?kind=chats') => new Promise<number>((ok, no) => { http.request(url + at, { method, headers }, (r) => { r.resume(); ok(r.statusCode!) }).on('error', no).end() }); assert.equal(statSync(f).mode & 0o777, 0o600)
  assert.deepEqual([await hit({ 'x-key': key }), await hit({}), await hit({ 'x-key': key.replace(/.$/, '!') }), await hit({ 'x-key': key, host: 'evil.test' }), await hit({ 'x-key': key, origin: 'null' }), await hit({ 'x-key': key, 'sec-fetch-site': 'cross-site' }), await hit({ 'x-key': key }, 'POST'), await hit({ 'x-key': key }, 'GET', 'x')], [200, 401, 401, 403, 403, 403, 405, 404])
  await b.stop(); assert.ok(!existsSync(f)); assert.notEqual((await curl(f, { kind: 'chats' })).code, 0); await b.start(); await until('又开了', () => existsSync(f)); assert.notEqual(inside(b.root).key, key)
})
test('Windows 的 curl 按系统编码送来的中文也认得', () => { assert.equal(read('kind=chats&person=%D6%D0%CE%C4').person, '中文'); assert.equal(read('kind=chats&person=%E4%B8%AD%E6%96%87+a').person, '中文 a'); return Promise.resolve() })
test('断开期间的补回来以后，也算新的', async () => {
  const b = await pc(), ask = asks(b.root); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', '断开以前', { conversation_id: 'c-1' })); await b.rows('messages', 1); const { mark } = await ask({ kind: 'chats' }); b.dws.set({ history: [old('h1', '断开的时候说的', { createTime: beijing(Date.now() - 120000).replace('T', ' ') })] }); await b.stop(); await b.start(); await b.rows('messages', 2); await b.is('dm', 'on'); const r = await ask({ kind: 'chats', since: mark }); assert.deepEqual([texts(r), r.items[0]!.chat], [['断开的时候说的'], '群「项目群」'])
})

const HOME = process.env.HOME!, AG = path.join(HOME, '.agents/skills'), CL = path.join(HOME, '.claude/skills'), fresh = (claude = true): void => { for (const d of ['.agents', '.claude']) rmSync(path.join(HOME, d), { recursive: true, force: true }); if (claude) mkdirSync(CL, { recursive: true }) }
test('小技能：开着个人事件才放；全关了、全部删除就收走；别的技能不动', async () => {
  fresh(); mkdirSync(path.join(AG, 'dingtalk-chat'), { recursive: true }); writeFileSync(path.join(AG, 'dingtalk-chat/SKILL.md'), '改过的'); const at = path.join(AG, SKILL), b = await pc(); assert.ok(!existsSync(at), '一开始'); await b.open('todo'); await until('放好了', () => existsSync(at)); for (const d of [AG, CL]) assert.equal(readlinkSync(path.join(d, SKILL)), path.join(b.root, 'skill', SKILL)); assert.ok(readFileSync(path.join(at, 'SKILL.md'), 'utf8').includes(path.join(b.root, 'ask.conf'))); await b.stop(); assert.ok(existsSync(at), '停了还在'); await b.start(); await b.is('todo', 'on')
  await b.set('todo', false); await until('收走了', () => !existsSync(at)); await b.open('todo'); await until('又放好了', () => existsSync(at)); await b.ask('wipe.all', { agreed: true }); assert.deepEqual([AG, CL].map((d) => existsSync(path.join(d, SKILL))), [false, false]); assert.equal(readFileSync(path.join(AG, 'dingtalk-chat/SKILL.md'), 'utf8'), '改过的')
})
test('小技能：不能链接就复制，换版本跟着换；别人的同名技能不动；没有 .claude 不替它建；两处是同一个文件夹只放一次', () => {
  fresh(false); const said: string[] = [], log = { say: (s: string) => said.push(s) } as never, dir = path.join(tmp(), 'skill'), at = path.join(AG, SKILL), f = path.join(at, 'SKILL.md'), copy = createSkill({ log, link: () => { throw Object.assign(new Error('不许'), { code: 'EPERM' }) } })
  copy.write(dir, '/x/一'); copy.put(true); assert.ok(!lstatSync(at).isSymbolicLink()); assert.match(said.join('\n'), /是复制的.*code=EPERM/); assert.ok(!existsSync(path.join(HOME, '.claude'))); copy.write(dir, '/x/二'); copy.put(true); assert.ok(readFileSync(f, 'utf8').includes('/x/二')); rmSync(dir, { recursive: true }); createSkill({ log }).put(true); copy.put(false); assert.ok(!existsSync(at)); const own = createSkill({ log }); own.write(dir, '/x/三'); own.put(true); assert.ok(lstatSync(at).isSymbolicLink()); rmSync(dir, { recursive: true }); own.write(dir, '/x/四'); assert.equal(own.put(true), false); assert.ok(readFileSync(f, 'utf8').includes('/x/四')); own.put(false); assert.ok(!existsSync(at)) // 源文件夹被删过，也认得是自己的
  mkdirSync(at); writeFileSync(f, '别人写的'); assert.equal(copy.put(true), true); assert.match(copy.troubles()[0]!.msg, /已经有别的 orca-dingtalk，没有盖掉它/); assert.equal(copy.put(false), true); copy.clear(); assert.deepEqual(copy.troubles(), []); assert.equal(readFileSync(f, 'utf8'), '别人写的'); assert.match(said.join('\n'), /已经有别的同名技能，不是插件放的，不动它/)
  const t = skillText('C:\\x y\\ask.conf', true); assert.match(t, /curl\.exe -K "C:\\x y\\ask\.conf"/); assert.ok(!/bash|\\\n/.test(t)); assert.ok(t.length < 1800, String(t.length)); return Promise.resolve()
})
