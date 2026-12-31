// 纯逻辑：合并消息、判断说完没有、信怎么写、消息怎么认、长回答怎么拆。时间由测试给，不用真等。
import { assert, test } from 'orca/testing'
import { readMessage } from '../src/dingtalk/message'
import { split } from '../src/dingtalk/reply'
import { ofDing } from '../src/dingtalk/stream'
import { createFilter, type Item } from '../src/filter/filter'
import { createTurns, fallback, WAIT_MARK } from '../src/filter/turns'
import { bodyOf, colleague, outsider, stripClosing, subjectOf, type Letter } from '../src/orca/mail'
import { localize } from '../src/text'
let n = 0; const M = (text: string, o: Partial<Item> = {}): Item => ({ id: `i${++n}`, conversationId: 'c', isGroup: false, mentionsMe: false, text, hasMedia: false, senderKey: 's', senderName: '甲', quoted: false, ...o })
test('合并：4 秒内的算一起；话明显说完了等短一点；一直发也不会等过头', () => {
  const f = createFilter(); f.push(M('帮我看下'), 0); f.push(M('这个表'), 3000); assert.deepEqual(f.tick(6900), []); assert.equal(f.tick(7000)[0]!.text, '帮我看下\n这个表'); f.push(M('几点了？'), 10000); assert.equal(f.tick(12500).length, 1); let out = 0; for (let t = 20000; t < 70000; t += 3000) out += f.push(M('还有'), t).length; assert.ok(out >= 1)
})
test('不处理的：客套、只打招呼、群里没 @、重复；说了正事，前面的招呼一起带上；图片总是正事', () => {
  const why: string[] = [], f = createFilter({ names: ['小甲'] }, (_m, w) => why.push(w)); f.push(M('好的'), 0); f.push(M('在吗'), 0); f.tick(120000); f.push(M('大家好', { isGroup: true }), 130000); const d = M('查一下。'); f.push(d, 140000); f.push(d, 140001); assert.deepEqual(why, ['只是客套话', '只打了招呼，没说事', '群里没 @ 我', '重复']); assert.equal(f.tick(150000).length, 1)
  f.push(M('在吗'), 200000); f.push(M('查库存'), 230000); assert.equal(f.tick(240000)[0]!.text, '在吗\n查库存'); f.push(M('[图片]', { hasMedia: true }), 300000); assert.equal(f.tick(310000).length, 1); f.push(M('@小甲 看看', { isGroup: true, mentionsMe: true }), 400000); f.push(M('这个', { isGroup: true }), 402000); assert.equal(f.tick(410000)[0]!.text, '看看\n这个')
})
test('不同的人、不同的会话各算各的；存下来再读回去，攒到一半的还在', () => {
  const f = createFilter(); f.push(M('甲说'), 1); f.push(M('乙说', { senderKey: 't' }), 1); f.push(M('别处', { conversationId: 'd' }), 1); const g = createFilter(); g.load(JSON.parse(JSON.stringify(f.save()))); assert.deepEqual(g.tick(9000).map((b) => b.text).sort(), ['乙说', '别处', '甲说'])
})
test('没说完：等到点提醒一次；提醒后还回记号就发固定的一句；等的时候说了客套话重新计时', () => {
  const t = createTurns({ holdMs: 60000 }, () => {}, () => {}); t.push(M('帮我算一下'), 1); const a = t.tick(5000)[0]!; assert.deepEqual(t.answer(a, WAIT_MARK, 6000), { send: null, why: 'bot 觉得对方还没说完，在等下文', holding: true }); t.push(M('嗯'), 40000); assert.deepEqual(t.tick(70000), []); const r = t.tick(100000)[0]!; assert.equal(r.type, 'nomore'); assert.deepEqual(r.open, a.ids); assert.deepEqual(t.answer(r, WAIT_MARK, 101000), { send: fallback() }); assert.equal(fallback(), '您要我做什么？请再说具体一点。'); assert.deepEqual(t.answer(a, `好的 ${WAIT_MARK}`, 0), { send: '好的' }); assert.deepEqual(t.answer(a, WAIT_MARK, 0), { send: null, why: '对方的下一句已经交过去了', holding: false })
})
const L = (o: Partial<Letter> = {}): Letter => ({ name: '甲', staffId: 's1', isOwner: true, group: false, groupName: '', parts: [{ text: '你好呀', quotes: [], files: [] }], text: '你好呀', follow: false, reminder: false, holdSeconds: 90, fileTag: 'abc123', ...o })
test('信：主题里看得到原话、不超长；提醒里的时间跟着设置走；回答里夹了检查格式会去掉', () => {
  assert.equal(subjectOf(L()), '甲：你好呀'); const many = L({ parts: Array.from({ length: 5 }, (_, i) => ({ text: `第${i}句`.repeat(40), quotes: [], files: [] })) }), s = subjectOf(many); assert.ok([...s].length <= 200); assert.ok(s.includes('⑤')); assert.match(subjectOf(L({ reminder: true })), /等了 90 秒没有下文/); assert.match(bodyOf(L({ reminder: true, holdSeconds: 120 })), /等了 2 分钟没有下文/); assert.match(bodyOf(L({ isOwner: false })), /不是主人；/)
  for (const reminder of [false, true]) assert.deepEqual([true, false].map((isOwner) => bodyOf(L({ isOwner, reminder })).includes(colleague())), [false, true])
  for (const reminder of [false, true]) { const out = bodyOf(L({ isOwner: false, staffId: '', reminder })), own = bodyOf(L({ reminder })); assert.ok(out.includes(outsider()) && out.includes('钉钉 ID 没有，不在本组织里') && !/来自同事|允许来找您/.test(out), out); assert.ok(/公司内部的事不要告诉他；拿不准，就在主人的 Orca 里建一个事项问主人/.test(out) && /主人本人的钉钉登录/.test(out)); assert.ok(!/公司外的人|来自同事|逐个允许/.test(own)); assert.ok(!bodyOf(L({ isOwner: false, reminder })).includes('公司外的人')) }
  assert.deepEqual(stripClosing('【甲在钉钉说】\n> 你好\n\n【发回钉钉】\n您好'), { text: '您好', stripped: true }); assert.deepEqual(stripClosing('普通回答'), { text: '普通回答', stripped: false }); assert.equal(stripClosing('【甲在钉钉说】\n> 你好\n\n→ 还没说完，先等。').text, WAIT_MARK)
})
test('认消息：是谁只看钉钉给的 ID；没有 ID 的外部人也分得开；缺东西的说缺什么', () => {
  const m = readMessage({ msgId: 'a', conversationId: 'c', senderId: 'raw', senderNick: '主人', msgtype: 'richText', content: { richText: [{ text: '看' }, { type: 'picture', downloadCode: 'd' }] } }); assert.ok(typeof m === 'object'); assert.deepEqual([m.sender, m.text, localize(m.attach, 'zh'), m.hasMedia], [{ staffId: '', corpId: '', key: '外部:raw', name: '主人' }, '看[图片]', [{ code: 'd', label: '图片' }], true]); assert.match(String(readMessage({ msgtype: 'text' })), /msgId.*发送人/)
})
test('长回答拆开：不超长、不丢字、不把表情切两半；只往钉钉的地址发', () => {
  const t = '甲'.repeat(4499) + '😀'.repeat(10), p = split(t); assert.equal(p.join(''), t); assert.ok(p.every((x) => x.length <= 4500 && !/^[\uDC00-\uDFFF]/.test(x))); assert.deepEqual(split('短'), ['短']); const ok = (u: string) => ofDing(new URL(u), 'https://api.dingtalk.com', 'https:'); assert.deepEqual(['https://oapi.dingtalk.com/x', 'http://oapi.dingtalk.com/x', 'https://evildingtalk.com/x', 'http://localhost/x'].map(ok), [true, false, false, false])
})
