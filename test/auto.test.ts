// 全自动：bot 写的回复由插件用主人的名义发。能发的只发一次；钱、合同、人事、承诺时间，回满了，停下了，都不发。
import { assert } from 'orca/testing'
import { readReply, replyMark, risk, riskName } from '../src/auto'
import { newsBody } from '../src/orca/news'
import { inZh } from '../src/text'
import { quiet, until } from './box'
import { FAST, news, pc, say, test } from './events-box'
import { answer, seen } from './help'
const TAG = /\[\[DINGTALK-REPLY-\w+\]\]/, back = (body: string, text: string): string => `${TAG.exec(body)?.[0] ?? '没有记号'}\n${text}`
type Box = Awaited<ReturnType<typeof pc>>
const auto = async (plan = {}, options = {}): Promise<Box> => { const b = await pc(plan, { ...FAST, ...options }, 'auto'); await b.open('dm', 'group', 'at'); return b }
const issue = (b: Box, w: RegExp) => until(`最近问题里有 ${w}`, async () => seen(await b.state()).issues.find((i) => !i.endAt && w.test(i.msg)), 30000)

/** 说到了哪一样，写成中文的叫法。risk 给的是不跟语言走的代号。 */
const named = (text: string, out = false): string => inZh(riskName(risk(text, out)))
test('要问主人的认得出来；平常的话不拦', () => {
  for (const [t, w] of [['这批货款什么时候付', '钱'], ['报价 3000 元可以吗', '钱'], ['合同盖章了吗', '合同'], ['下周帮我请假', '人事'], ['盘点表什么时候给我', '承诺时间'], ['明天能给吗', '承诺时间'], ['周五前可以交吗', '承诺时间']] as const) assert.equal(named(t), w, t)
  for (const t of ['会议室在几楼', '上次那个表格发我一份', '明天的会改到三楼了', '在吗，问个事']) assert.equal(risk(t), '', t)
  for (const [t, w] of [['明天下班前发你', '承诺时间'], ['保证没问题', '承诺时间'], ['周五之前完成', '承诺时间'], ['一共 300 元', '钱']] as const) assert.equal(named(t, true), w, t)
  for (const t of ['好的，我看一下', '在三楼 301', '明天的会在三楼']) assert.equal(risk(t, true), '', t); return Promise.resolve()
})
test('认回复：没有这一封的记号就什么都不发；图片写法改掉，免得把本机的文件传出去', () => {
  const m = replyMark('ab12cd'); assert.deepEqual(readReply('好了', 'ab12cd'), { text: '', why: '' }); assert.deepEqual(readReply(`${m}\n在三楼\n第二行`, 'ab12cd'), { text: '在三楼\n第二行', why: '' }); assert.deepEqual(readReply(`先说一句\n> ${m} 在三楼`, 'ab12cd'), { text: '在三楼', why: '' })
  assert.equal(inZh(readReply(`${replyMark('ffffff')}\n在三楼`, 'ab12cd').why), '记号对不上'); assert.equal(readReply(`${m}\n看 ![表](/tmp/a.png)`, 'ab12cd').text, '看 [表](/tmp/a.png)'); for (const t of ['!![表](/tmp/a.png)', '!!![表](/tmp/a.png)', '![![表](/tmp/a.png)](/tmp/b.png)', '![表][x]\n\n[x]: /tmp/a.png']) assert.ok(!readReply(`${m}\n${t}`, 'ab12cd').text.includes('!['), t); assert.equal(inZh(readReply(`${m}\n${'长'.repeat(3001)}`, 'ab12cd').why), '太长了'); assert.equal(readReply(`${m}\n${m}`, 'ab12cd').text, ''); assert.equal(readReply(m, 'ab12cd').text, '')
  const g = [{ kind: 'dm' as const, title: '', late: false, lines: [{ at: 0, who: '甲', text: 'x', files: [] }] }]; assert.ok(newsBody(g, { mode: 'auto', tag: 'ab12cd' }).includes(m)); assert.match(newsBody(g, { mode: 'auto', stop: '说到了钱' }), /不能回对方，因为说到了钱.*建一个事项/); assert.ok(!TAG.test(newsBody(g, { mode: 'auto', stop: '说到了钱' }) + newsBody(g, { mode: 'auto' }) + newsBody(g))); return Promise.resolve()
})
test('一问一答：单聊发给那个人，群里发到那个群；带 AI 标记和编号；两个会话两个聊天；日志里没有内容', async () => {
  const b = await auto(); b.dws.feed(say('o2o_all', '会议室在几楼呀')); b.dws.feed(say('at', '投影仪谁在用', { conversation_id: 'cid-g', sender: '来信人乙', sender_open_dingtalk_id: 'open-b' }))
  await news(b, 2); const dm = b.news().find((x) => x.body.includes('会议室'))!, at = b.news().find((x) => x.body.includes('投影仪'))!; assert.ok(!dm.body.includes('投影仪')); assert.deepEqual([dm.asked, at.asked], ['new', 'new']); assert.match(dm.body, /主人选的是「全自动」/); assert.notEqual(TAG.exec(dm.body)![0], TAG.exec(at.body)![0])
  answer(b.dir, dm, back(dm.body, '在三楼，悄悄话一句\n第二行')); await until('回了单聊', () => b.dws.sent().length === 1); answer(b.dir, at, back(at.body, '没人用')); const [p, q] = await until('回了群', () => b.dws.sent().length === 2 && b.dws.sent())
  assert.deepEqual([p!.to, p!.single, p!.text, p!.ai, q!.to, q!.single, q!.text], ['open-never-log', true, '在三楼，悄悄话一句\n第二行', 'true', 'cid-g', false, '没人用']); assert.match(p!.key, /^orca-[0-9a-f]{24}$/); assert.notEqual(p!.key, q!.key)
  b.dws.feed(say('o2o_all', '那几点能进去呢')); const more = await news(b, 3); assert.equal(more.asked, dm.chat); answer(b.dir, more, '好了'); await quiet(2500); assert.equal(b.dws.tries(), 2); assert.deepEqual(b.d.said, []); for (const w of ['悄悄话', '会议室', '来信人甲', 'open-never-log', 'conv-never-log']) assert.ok(!b.logs().includes(w), w)
})
test('说到钱的只来问主人，bot 硬要回也不发；bot 自己写了承诺时间，拦下来告诉主人', async () => {
  const b = await auto(); b.dws.feed(say('o2o_all', '这笔货款付了没')); const one = await news(b, 1); assert.match(one.body, /不能回对方，因为说到了钱/); answer(b.dir, one, '[[DINGTALK-REPLY-abcdef]]\n付了'); await quiet(1500); assert.equal(b.dws.tries(), 0)
  b.dws.feed(say('o2o_all', '盘点表做了吗', { conversation_id: 'c2' })); const two = await news(b, 2); answer(b.dir, two, back(two.body, '明天下班前发你')); const tell = await until('告诉主人', () => b.news().find((x) => /没有发，因为里面说到了承诺时间/.test(x.subject))); assert.ok(!TAG.test(tell.body)); assert.equal(b.dws.tries(), 0)
})
test('同一会话一小时最多回几次，到了只提醒，最近问题里说一句；别的会话照样回', async () => {
  const b = await auto({}, { autoLimit: 1 }); b.dws.feed(say('o2o_all', '第一个问题呀')); const one = await news(b, 1); answer(b.dir, one, back(one.body, '答一')); await until('回了', () => b.dws.sent().length === 1)
  b.dws.feed(say('o2o_all', '第二个问题呀')); const two = await news(b, 2); assert.match(two.body, /这一小时已经回了 1 次/); assert.ok(!TAG.test(two.body)); await issue(b, /这一小时已经替你回了 1 次，先只提醒你/); b.dws.feed(say('o2o_all', '另一个人问的', { conversation_id: 'c2' })); const other = await news(b, 3); assert.match(other.body, TAG)
})
