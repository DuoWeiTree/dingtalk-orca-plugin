// 一封新邮件，「邮箱助手」还会再发一条私聊：对得上就只留邮件那一条提醒，拿不准就都提醒。
import { assert } from 'orca/testing'
import { match, type Letter } from '../src/same'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { quiet, until } from './box'
import { ME, TWO, type Plan } from './dws'
import { dirOf, FAST, next, pc, say, test } from './events-box'
type Pc = Awaited<ReturnType<typeof pc>>
const WAIT = 4000, HELPER = '邮箱助手', TITLE = '十二月对账单', body = (t: string): string => `你有一封新邮件\n${t}\n摘要写在这里 never-log\n[查看](https://x.invalid/a)`
const on = (b: Pc, org: string) => until(`${org} 在收`, async () => { const c = (await b.state()).companies.find((x) => x.org === org); return c?.state === 'on' && c.events.every((e) => e.status === 'on') }, 20000)
const two = async (plan: Plan = {}, options = {}): Promise<Pc> => { process.env.DINGTALK_ORCA_MAIL_WAIT = String(WAIT); const b = await pc({ in: [TWO, ME], ...plan }, { ...FAST, ...options }, 'new'); await b.mode('copilot'); await on(b, '假公司'); await on(b, '第二公司'); return b }
const mail = (b: Pc, id: string, at = Date.now(), who = TWO): void => b.dws.feed({ type: 'user_mail_message_created', event_id: `x${next()}`, biz_id: `b${next()}`, timestamp: at, event_time: at, message_id: id, email: 'me' }, who)
const chat = (b: Pc, text: string, x = {}): void => b.dws.feed(say('o2o_all', text, { sender: HELPER, sender_open_dingtalk_id: 'helper-open', conversation_id: 'conv-helper', ...x }), ME)
const told = (b: Pc, w = '摘要写在这里'): number => b.news().reduce((n, x) => n + x.body.split(w).length - 1, 0), lines = (b: Pc, re: RegExp): string[] => [...new Set(b.logs().split('\n').filter((l) => re.test(l)).map((l) => l.replace(/^.*?副驾驶：/, '')))]
const SAME = /邮箱助手的一条私聊和「第二公司」的一封邮件是同一封（按标题，相差 [\d.]+ 秒，(邮件|私聊)先到），只存下，不提醒/, ALONE = /邮箱助手的一条私聊等了 .*，没有对上邮件，照常提醒：/

test('邮件从另一家来，私聊先到或者后到、标题查得慢：都只留邮件那一条；别的私聊不跟着等', async () => {
  const b = await two({ mails: { m1: { subject: TITLE }, m2: { subject: '第二封的标题', wait: 1500 } } }); mail(b, 'm1'); await until('标题', () => b.sql("SELECT * FROM mails WHERE subject<>''", TWO).length === 1); chat(b, body(TITLE)); chat(b, body(`**第二封的标题**`)); mail(b, 'm2'); const t = Date.now(); b.dws.feed(say('o2o_all', '普通的一句', {}), ME)
  await until('普通的交了', () => told(b, '普通的一句') === 1); assert.ok(Date.now() - t < WAIT, '跟着等了'); await until('两条都对上了', () => lines(b, SAME).length === 2 || b.logs().match(new RegExp(SAME, 'g'))!.length >= 4); await quiet(WAIT + 1500)
  assert.equal(told(b), 0); assert.equal(b.sql(`SELECT * FROM messages WHERE sender='${HELPER}'`).length, 2, '要存下'); assert.equal(b.sql('SELECT * FROM pending').length, 0); assert.equal(b.sql("SELECT * FROM pending WHERE kind='mail'", TWO).length, 2); assert.ok(!b.logs().includes(TITLE) && !b.logs().includes('第二封的标题') && !b.logs().includes('never-log'))
})
test('没有邮件的：等满了照常提醒一次；插件重启也接着等，不丢不重', async () => {
  const b = await two(); chat(b, body(TITLE)); await until('存下了', () => b.sql('SELECT * FROM pending').length === 1); await quiet(1500); assert.equal(told(b), 0, '没等'); await b.stop(); await b.start(); await until('提醒了', () => told(b) === 1, 20000); await quiet(2500); assert.equal(told(b), 1); assert.equal(lines(b, ALONE).length, 1); assert.match(b.logs(), /照常提醒：前后 2 分钟里没有别的邮件可对/)
})
for (const [name, m, title, why] of [['没查成', { fail: true }, TITLE, /1 封标题没查成/], ['查得太晚', { subject: TITLE, wait: WAIT + 2500 }, TITLE, /1 封标题还没查到/], ['太短', { subject: '对账单' }, '对账单', /1 封标题不到 4 个字/], ['不是整行一样', { subject: '十二月对账' }, TITLE, /1 封标题对不上/]] as const) test(`标题${name}：两条都提醒，日志写明是这一种`, async () => {
  const b = await two({ mails: { m1: m } }); mail(b, 'm1'); chat(b, body(title)); await until('提醒了', () => told(b) === 1, 20000); assert.match(b.logs(), why); await quiet(3000); assert.equal(told(b), 1); assert.equal(b.sql("SELECT * FROM pending WHERE kind='mail'", TWO).length, 1); assert.ok(!SAME.test(b.logs()))
})
test('一封信只抵一条私聊，重启以后也记得', async () => {
  const b = await two({ mails: { m1: { subject: TITLE } } }); mail(b, 'm1'); chat(b, body(TITLE)); await until('抵掉了', () => SAME.test(b.logs())); await b.stop(); await b.start(); await on(b, '假公司'); await on(b, '第二公司'); chat(b, body(TITLE)); await until('第二条提醒了', () => told(b) === 1, 20000); await quiet(2000); assert.equal(told(b), 1); assert.match(b.logs(), /没有别的邮件可对/)
})
test('邮件已经交给 bot 了，私聊才来：也算同一封', async () => {
  const b = await two({ mails: { m1: { subject: TITLE } } }); mail(b, 'm1'); await until('标题', () => b.sql("SELECT * FROM mails WHERE subject<>''", TWO).length === 1)
  const db = new DatabaseSync(path.join(dirOf(TWO), 'inbox.db')); db.exec('UPDATE pending SET came=came-600000'); db.close(); b.dws.feed(say('o2o_all', '叫它看一眼', { sender_open_dingtalk_id: 'open-b', conversation_id: 'conv-b' }), TWO); await until('邮件交了', () => told(b, `新邮件「${TITLE}」`) === 1); chat(b, body(TITLE)); await until('抵掉了', () => SAME.test(b.logs())); await quiet(WAIT + 1000); assert.equal(told(b), 0)
})
test('邮件那一种关着：信没有收，「邮箱助手」照样提醒', async () => {
  const b = await two({ mails: { m1: { subject: TITLE } } }); await b.set('mail', false); await b.is('mail', 'off'); mail(b, 'm1'); chat(b, body(TITLE)); await until('提醒了', () => told(b) === 1, 20000)
})
test('认同一封的规矩：整行、2 分钟内、挑最近的、用过的不算', async () => {
  const T = 1e12, c = { id: 'c', at: T, came: T, text: `头\n  ${TITLE}  \n尾` }, L = (x: Partial<Letter> = {}): Letter => ({ id: 'a', at: T, subject: TITLE, titled: T, chat: '', tries: null, ...x }), hit = (...l: Letter[]): string => match(c, l).hit?.id ?? match(c, l).why; process.env.DINGTALK_ORCA_MAIL_WAIT = ''
  assert.deepEqual([hit(L({ at: T + 120000 })), hit(L({ at: T - 120001 })), hit(L({ chat: 'c' })), hit(L({ chat: 'd' })), hit(L({ at: T + 5000 }), L({ id: 'b', at: T - 3000 })), hit(L({ titled: T + 60000 }))], ['a', '前后 2 分钟里没有别的邮件可对', 'a', '前后 2 分钟里没有别的邮件可对', 'b', 'a'])
  assert.deepEqual([hit(L({ titled: T + 60001 })), hit(L({ subject: '', titled: 0 })), hit(L({ titled: 0, tries: 0 }), L({ titled: 0, tries: 1 }), L({ subject: '月对账单' }))], ['前后 2 分钟里的邮件，1 封标题查到时已经过了 60 秒', '前后 2 分钟里的邮件，1 封没有标题', '前后 2 分钟里的邮件，1 封标题还没查到，1 封标题没查成，1 封标题对不上'])
})
