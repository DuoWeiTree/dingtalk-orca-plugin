// 界面换成英文以后的个人事件：dws 还是用中文跑，它和钉钉的中文报错照样认得出；行上、最近问题里、点了以后回的那一句，插件自己的说法是英文，钉钉的原话和 bot 的名字原样；日志还是中文；写给 bot 的照当时的语言。
import { assert } from 'orca/testing'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { localize, setLang } from '../src/text'
import { until } from './box'
import { FAST, pc, rival, say, test as base, type Kind } from './events-box'
import { answer, browse, seen } from './help'
type Pc = Awaited<ReturnType<typeof pc>>
/** 照英文写成字，和英文界面收到的一样。 */
const en = <T>(x: T) => localize(x, 'en')
/** 这一项里界面是英文，完了换回中文，不影响别的测试。 */
const test = (name: string, fn: () => Promise<void>) => base(name, async () => { try { await fn() } finally { setLang('zh') } })
/** 在设置里选英文，和主人在界面上选的一样；等后台也换过去。 */
const english = async (b: Pc): Promise<void> => { assert.equal((await b.ask('lang.set', { language: 'en' })).ok, true); await until('界面换成英文了', async () => (await b.state()).lang === 'en') }
/** 后台交出来的原样（还没写成字的），中英各写一遍来比。row：等这一种变成这个状态，取它那一行；issue：没好的问题里的一条。 */
const row = async (b: Pc, k: Kind, status: string) => { await b.is(k, status); return (await b.rawState()).events.find((e) => e.id === k)! }
const issue = (b: Pc, key: string) => until(`最近问题里有 ${key}`, async () => (await b.rawState()).issues.find((i) => !i.endAt && i.key.endsWith(key)))
/** 在本机网页上点一下，回来的那一句也是原样的。 */
const click = async (b: Pc, n: string, i: object): Promise<[string, string]> => { const d = await (await browse(b.ask as never)).act(n, i) as { message: unknown }; return [seen(d).message as string, en(d).message as string] }
const mode = (b: Pc, m: string, botId = 'b1', agreed = true) => click(b, 'event.mode', { mode: m, botId, agreed })
const TAG = /\[\[DINGTALK-REPLY-\w+\]\]/, CAL = 'user_calendar_event_changed'
const lookup = async (b: Pc, q: string) => { const c = readFileSync(path.join(b.root, 'ask.conf'), 'utf8'), url = c.match(/url = "(.+)"/)![1]!, key = c.match(/x-key: (.+)"/)![1]!, r = await fetch(url + '?' + q, { headers: { 'x-key': key } }); return await r.json() as { ok: boolean; tips: string[] } }

test('界面是英文：公司没开通、连不上、没有邮箱、旧的 dws 不认参数，照样认得出；行上自己写的是英文，钉钉的原话照原样；日志还是中文', async () => {
  const b = await pc({ refuse: [CAL], boxes: [] }); await english(b)
  await b.set('calendar', true); const cal = await row(b, 'calendar', 'failed'); assert.deepEqual([en(cal).why, seen(cal).why, cal.on], ['该组织未开通此事件. Retrying automatically', '该组织未开通此事件，会自动再试', true])
  await b.set('mail', true); const mail = await row(b, 'mail', 'failed'); assert.deepEqual([en(mail).why, seen(mail).why], ['No DingTalk mailbox', '没有钉钉邮箱'])
  b.dws.set({ hang: true, wait: 300 }); await b.set('todo', true); const todo = await row(b, 'todo', 'failed'); assert.deepEqual([en(todo).why, seen(todo).why], ["Can't connect to DingTalk. Retrying automatically", '连不上钉钉，会自动再试']); b.dws.set({ hang: false }); await b.is('todo', 'on')
  b.dws.set({ boxes: ['addr-never-log@x'], oldMail: true }); await b.set('mail', true); await b.is('mail', 'on'); assert.deepEqual(b.dws.did('event consume user_mail_message_created').map((l) => l.match(/--email(?:-uid)? /)?.[0]), ['--email-uid ', '--email '])
  const log = b.logs(); for (const w of [/「日历」没开成：该组织未开通此事件，会自动再试/, /「邮件」没开成：没有钉钉邮箱/, /「待办」没开成：连不上钉钉，会自动再试/, /dws 不认 --email-uid，可能是旧版本，改成按邮箱地址收/]) assert.match(log, w); for (const w of ['Retrying', 'No DingTalk mailbox', "Can't connect"]) assert.ok(!log.includes(w), `日志里有英文的「${w}」`)
})
test('界面是英文：有别的程序在收，照样拦得住；行上和最近问题里是英文，换回中文看还是原来那一句', async () => {
  const b = await pc(); await english(b); await b.tap('dm'); await b.stop(); rival(); await b.start(); const r = await row(b, 'dm', 'failed'); assert.deepEqual([en(r).why, seen(r).why, r.on], ['Another program on this computer is already receiving these', '这台电脑上另一个程序已经在收', true])
  const i = await issue(b, 'event.dm'); assert.equal((await b.state()).lang, 'en', '重开以后还是英文')
  assert.deepEqual([en(i).source, en(i).badge, en(i).msg, i.act], ['Direct messages', 'Failed', 'Another program on this computer is already receiving these. Close it, then retry.', 'events']); assert.deepEqual([seen(i).source, seen(i).badge, seen(i).msg], ['私聊消息', '没开成', '这台电脑上另一个程序已经在收，请关闭后再试。'])
  assert.match(b.logs(), /有别的程序在收钉钉消息，进程编号 4321，先不开/); assert.match(b.logs(), /「私聊消息」没开成：这台电脑上另一个程序已经在收/)
})
test('界面是英文：点了以后回的那一句是英文，bot 的名字原样；bot 来查时，给它的提示照当时的语言', async () => {
  const b = await pc({}, FAST); await b.tap('dm'); assert.ok((await lookup(b, 'kind=chats')).tips.some((t) => /主人只开了「私聊消息」，别的聊天本机没有，请用 dws 查/.test(t))); await english(b)
  assert.ok((await lookup(b, 'kind=chats')).tips.some((t) => /The owner only turned on "Direct messages"\. Other chats aren't stored on this computer; use dws to look them up/.test(t)), '写给 bot 的提示没有跟着换成英文')
  assert.deepEqual(await mode(b, 'copilot', 'b2'), ['已换给「小乙」', 'Switched to "小乙"']); assert.deepEqual(await mode(b, 'copilot', 'b1'), ['已改由「小甲」继续', 'Now continuing with "小甲"'], '小乙暂停着，换回小甲算接着做')
  assert.deepEqual(await mode(b, 'off'), ['个人事件已切回「静默」', 'Personal events switched back to Silent']); assert.deepEqual(await click(b, 'event.set', { id: 'dm', on: true }), ['要先选副驾驶或全自动', 'Choose Copilot or Autopilot first'])
  assert.deepEqual(await mode(b, 'auto', 'b1', false), ['全自动要先确认', 'Confirm Autopilot first']); assert.deepEqual(await mode(b, 'auto'), ['已开启「全自动」（小甲）', 'Autopilot is on (小甲)']); assert.deepEqual(await mode(b, 'copilot'), ['已结束全自动，切回「副驾驶」', 'Autopilot ended. Back to Copilot'])
})
test('界面是英文：钉钉要先授权，照样认得出（看的是代号），全自动停下；最近问题和点「重试」回的那一句是英文', async () => {
  const b = await pc({ send: 'pat' }, FAST, 'auto'); await b.open('dm', 'group'); await english(b)
  b.dws.feed(say('o2o_all', '打印机在哪')); const one = await until('交给 bot 了', () => b.sent().find((x) => TAG.test(x.body))); answer(b.dir, one, `${TAG.exec(one.body)![0]}\n二楼`)
  await until('停下了', async () => (await b.state()).halt?.why === 'auth'); const i = await issue(b, 'event.auth')
  assert.deepEqual([en(i).source, en(i).badge, en(i).msg], ['Autopilot', 'Paused', 'DingTalk needs your authorization first. Autopilot is paused; you only get reminders for now']); assert.deepEqual([seen(i).source, seen(i).badge, seen(i).msg], ['全自动', '已暂停', '钉钉要你先授权，全自动已暂停，先只提醒你'])
  assert.match((await mode(b, 'auto'))[1], /^(Authorize on the page that opened, then click "Retry"|DingTalk needs your authorization first, but this computer can't open the authorization page\. Check the log)$/); assert.equal((await b.state()).halt?.why, 'auth')
  b.dws.set({ send: '' }); assert.deepEqual(await mode(b, 'auto'), ['授权好了，全自动已恢复', 'Authorized. Autopilot is back on']); await until('不停了', async () => !(await b.state()).halt); assert.match(b.logs(), /钉钉要先授权才能发，全自动先停着，只提醒主人/); assert.ok(!b.logs().includes('never-log'))
})
