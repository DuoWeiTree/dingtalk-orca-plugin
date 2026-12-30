// 个人事件，断和停：断了自己接上，聊天补回来；监听没了重新开；换账号、退出就停；附件；全部删除；登录快到期。
import { assert } from 'orca/testing'
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { inboxRoot, openInbox } from '../src/store/inbox'
import { quiet, until } from './box'
import { ME, OTHER } from './dws'
import { dirOf, FAST, news, old, pc, say, sql, test } from './events-box'

test('断了写正在打开，连上再收；断开期间的聊天补回来，@ 过的也标上；重复的不多存；关过再开不补', async () => {
  const b = await pc(); await b.open('dm', 'group', 'at'); assert.deepEqual(b.dws.did('chat message'), []); b.dws.set({ history: [old('h1', '断开时来的'), old('h2', '断开时 @ 的')], mentions: [old('h2', '断开时 @ 的')] }); b.dws.feed({ say: 'reconnecting' }); await b.is('dm', 'opening'); b.dws.feed({ say: 'connected' }); await b.is('dm', 'on')
  await b.rows('messages', 2); await until('标上 @', () => b.sql('SELECT id FROM messages WHERE at_me=1')[0]?.id === 'h2'); assert.deepEqual(b.sql('SELECT title FROM conversations'), [{ title: '项目群' }]); assert.match(b.dws.did('chat message list-all')[0]!, /--start \d{4}-\d\d-\d\d \d\d:\d\d:\d\d --end .* --page-all .*--profile/); assert.match(b.logs(), /补「(私聊消息|群消息|私聊消息、群消息)」断开期间的：3 分 \d+ 秒里有 2 条，新的 [12] 条/); assert.ok(!b.logs().includes('断开时来的'))
  const k = b.dws.did('chat message').length; await b.set('dm', false); await b.is('dm', 'off'); await b.set('dm', true); await b.is('dm', 'on'); await quiet(500); assert.ok(!b.dws.did('chat message').slice(k).some((l) => l.includes('list-all')))
})
test('翻记录没翻完就拆成两半再翻；翻不成的写进最近问题，会再试', async () => {
  const b = await pc(); await b.open('dm', 'group'); b.dws.set({ notFull: 1, history: [old('h1', 'x')] }); const db = new DatabaseSync(path.join(dirOf(), 'inbox.db')); db.exec(`UPDATE meta SET v='${Date.now() - 3600000}' WHERE k IN ('done.dm','done.group')`); db.close(); b.dws.feed({ say: 'reconnecting' }); await b.is('dm', 'opening'); b.dws.feed({ say: 'connected' }); await until('翻了三次', () => b.dws.did('chat message list-all').length >= 3); await until('补完', () => /补「(私聊消息|群消息|私聊消息、群消息)」断开期间的：1 小时/.test(b.logs()))
  b.dws.set({ broken: true }); b.dws.feed({ say: 'reconnecting' }); await b.is('dm', 'opening'); b.dws.feed({ say: 'connected' }); const s = await until('写进最近问题', async () => { const x = await b.state(); return x.issues.some((i) => !i.endAt) && x }); assert.equal(s.issues[0]!.msg, '断开期间的消息还没补上，会自动再试'); assert.match(b.logs(), /没成：Error: .*chat message list-all.*它说：某个原因，1 分钟后再试/); assert.equal((await b.row('dm')).status, 'on')
})
test('监听自己没了（退出码是 0 也算），会重新开；重开插件接着收；停插件不留东西在跑', async () => {
  const b = await pc(); await b.open('todo'); b.dws.feed({ die: true }); await until('又开了一次', () => b.dws.did('event consume').length === 2); await b.is('todo', 'on'); assert.match(b.logs(), /自己退出了.*退出码 0/); await b.stop(); await until('都停了', () => !b.dws.live().length); await b.start(); await b.is('todo', 'on'); assert.match(b.logs(), /个人事件：副驾驶，交给「小甲」，开着 待办/)
})
test('退出登录之前先停下；换个人，各存各的，原来那个人再登录接着用', async () => {
  const b = await pc(); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', '给小测的')); await b.rows('messages', 1); assert.equal((await b.ask('login.out')).ok, true); assert.deepEqual(b.dws.live(), []); await b.is('dm', 'off'); assert.ok(existsSync(dirOf())); const calls = b.dws.calls(), out = calls.findIndex((l) => l.startsWith('auth logout')); assert.ok(out > 0 && !calls.slice(out).some((l) => l.startsWith('event')))
  b.dws.set({ next: 'ok', login: OTHER }); await b.ask('login.start'); await until('小乙', async () => (await b.state()).login.who?.name === '小乙'); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', '给小乙的')); await until('存到小乙那里', () => b.sql('SELECT text FROM messages', OTHER)[0]?.text === '给小乙的'); assert.equal(b.sql('SELECT * FROM messages').length, 1)
  await b.ask('login.close'); b.dws.set({ login: ME }); await b.ask('login.start'); await until('又开了', () => b.dws.did('event consume').length === 5 && b.dws.live().length === 1); await b.is('dm', 'on'); assert.equal(b.dws.live().length, 1); assert.equal(b.sql('SELECT * FROM messages', OTHER).length, 1)
})
test('附件存在这条消息自己的文件夹里；太大的不留', async () => {
  const b = await pc({ files: { '表.xlsx': 'abc', '大.zip': 'x'.repeat(1100000) } }, { maxFileMB: 1 }); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', '[文件] 表.xlsx fileId: f1')); const all = await b.rows('attachments', 2); const [big, ok] = [all.find((x) => x.name === '大.zip')!, all.find((x) => x.name === '表.xlsx')!]; assert.equal(big.file, null); const f = path.join(dirOf(), String(ok.file)); assert.equal(readFileSync(f, 'utf8'), 'abc'); assert.equal(statSync(f).mode & 0o777, 0o600); await until('收拾干净', () => !existsSync(path.join(dirOf(), 'coming')))
})
test('全部删除：开关都关掉；收到的只有勾了才删；过期的自己清掉', async () => {
  const b = await pc(); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', 'x', { event_time: Date.now() - 200 * 86400000 })); b.dws.feed(say('o2o_all', 'y')); await b.rows('messages', 2); await b.stop(); await b.start(); await b.is('dm', 'on'); assert.deepEqual(b.sql('SELECT text FROM messages'), [{ text: 'y' }]); assert.equal((await b.ask('wipe.all', { agreed: true })).ok, true); await b.is('dm', 'off'); assert.deepEqual([b.dws.live(), b.sql('SELECT text FROM messages'), b.sql('SELECT * FROM meta')], [[], [{ text: 'y' }], []]); assert.equal((await b.state()).personal, inboxRoot())
  await b.ask('wipe.all', { agreed: true, personal: true }); assert.ok(!existsSync(inboxRoot())); assert.equal((await b.state()).personal, '')
})
test('登录快到期，提醒重新扫码；还早就不说', async () => { const b = await pc({ until: new Date(Date.now() + 4 * 86400000).toISOString() }), s = await until('提醒', async () => { const x = await b.state(); return x.issues.length && x }); assert.deepEqual([s.issues[0]!.source, s.issues[0]!.act], ['钉钉登录', 'login']); assert.match(s.issues[0]!.msg, /^\d+ 月 \d+ 日到期，请重新扫码登录$/); await b.close(); const c = await pc({ until: new Date(Date.now() + 20 * 86400000).toISOString() }); await quiet(500); assert.deepEqual((await c.state()).issues, []) })
// ---------- 附件没取下来 ----------
const DRIVE_ID = '9'.repeat(12), DRIVE = `> [一份 - 表](dingtalk://dingtalkclient/page/yunpan?route=previewDentry&amp;spaceId=77&amp;fileId=${DRIVE_ID}&amp;type=file)`, NO_NODE = { error: `指定的节点不存在或无权访问。dentryUuid: ${DRIVE_ID}&amp;type=file` }
const asked = (b: Awaited<ReturnType<typeof pc>>): number => b.dws.did('chat +messages-mget').length, due = (): void => sql("UPDATE chores SET next=0 WHERE kind='file'"), OFF_DRIVE = '有 1 个钉盘文件没取下来，请到钉钉里看'
test('钉盘文件的链接：只试一次，信里直接说没取下来，不说还没下载好', async () => {
  const b = await pc({ lost: [NO_NODE] }, FAST); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', DRIVE)); const m = await news(b, 1); assert.ok(m.body.includes(`（附件：${OFF_DRIVE}）`), m.body); assert.ok(!m.body.includes('还没下载好')); assert.equal(asked(b), 1)
  assert.deepEqual([b.sql('SELECT files,drive FROM missed'), b.sql("SELECT * FROM chores WHERE kind='file'")], [[{ files: 0, drive: 1 }], []]); assert.match(b.logs(), /取附件：.*存下 0 个，1 个没下载成（钉盘文件 1 个，不再试）/); await b.close()
})
test('只成了一部分：信里列出到手的，也说少了几个；别的附件照旧再试，试完说没取下来', async () => {
  const b = await pc({ files: { '表.xlsx': 'abc' }, lost: [NO_NODE, { error: '服务忙' }] }, FAST), text = `fileId: f1 mediaId=m2 ${DRIVE}`; await b.open('dm', 'group'); b.dws.feed(say('o2o_all', text)); const m = await news(b, 1); for (const w of ['表.xlsx，在本机', '还有 1 个没下载好', OFF_DRIVE]) assert.ok(m.body.includes(w), `${w}\n${m.body}`)
  const id = String(b.sql('SELECT id FROM messages')[0]!.id); for (const n of [2, 3, 4]) { await until('上一次记完了', () => b.sql("SELECT tries FROM chores WHERE kind='file'")[0]?.tries === n - 1); due(); b.dws.feed(say('o2o_all', `再说一句 ${n}`)); await until(`第 ${n} 次`, () => asked(b) === n) } await until('不再试了', () => /取附件没成：[^\n]*不再试了/.test(b.logs()) && !b.sql("SELECT * FROM chores WHERE kind='file'").length)
  const x = await openInbox(dirOf(), { name: ME.user_name, org: ME.corp_name }, { say: () => {}, hideId: () => {}, hideSecret: () => {} } as never); try { const r = x.find({ topic: 'chats', person: '', group: '', words: ['表'], from: 0, to: Date.now() + 1000, since: '', page: '', limit: 9 }).items.find((i) => i.id === id)!; const f = JSON.stringify(r.files); for (const w of ['表.xlsx', '有 1 个附件没取下来，请到钉钉里看', OFF_DRIVE]) assert.ok(f.includes(w), f); assert.ok(!f.includes('没下载好')) } finally { x.close() }
  await b.close()
})
test('认的是钉盘的链接，不是编号的样子；整个没取成，照消息里写的数；后来取成了就不再说', async () => {
  const x = await openInbox(dirOf(), { name: 'x', org: 'y' }, { say: () => {}, hideId: () => {}, hideSecret: () => {} } as never), put = (id: string, text: string): void => { x.save(say('o2o_all', text, { message_id: id })) }
  try {
    put('a', `mediaId=1&amp;type=file ${DRIVE}`); assert.deepEqual(x.miss('a', [{ error: '编号 1&amp;type=file 不行' }]), { files: 1, drive: 0 }); assert.deepEqual(x.miss('a', [NO_NODE]), { files: 0, drive: 1 }); assert.deepEqual(x.miss('a', null), { files: 1, drive: 1 }); assert.deepEqual(x.miss('a', []), { files: 0, drive: 0 }); assert.equal(x.count('missed'), 0)
    put('b', DRIVE.replaceAll('&amp;', '&')); assert.deepEqual(x.miss('b', [{ error: '没说是哪个' }]), { files: 0, drive: 1 }); x.giveUp('b'); assert.deepEqual(x.all("SELECT files,drive FROM missed WHERE id='b'").map((r) => ({ ...r })), [{ files: 0, drive: 1 }]); put('c', 'fileId: f1'); x.giveUp('c'); assert.equal(x.all("SELECT files FROM missed WHERE id='c'")[0]!.files, 1)
  } finally { x.close() }
})
