// 副驾驶，不顺的时候：关掉再开、自己发的、机器人回的、bot 暂停、换 bot、事后对一遍。
import { assert } from 'orca/testing'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { quiet, until } from './box'
import { bots, FAST, IM, news, old, pc, say, silent, sql, test } from './events-box'
import { answer, BOTS, ding } from './help'

test('关掉再开接着交；关着的时候来的合成一封；自己发的不交', async () => {
  const b = await pc({ own: [{ openMessageId: 'x0', senderOpenDingTalkId: 'me-open', createTime: '2026-01-01 10:00:00' }] }, { urgentSeconds: 2 }); await b.open('dm', 'group'); b.dws.feed(say('o2o_all', '还没交就关了')); await b.rows('messages', 1); await b.stop(); assert.deepEqual(b.news(), [])
  const o = (id: string, text: string, x = {}) => { const y = old(id, text, x); return { ...y, title: '来信人丙', singleChat: true, openConversationId: 'c-old' } }; b.dws.set({ history: [o('h1', '关着时来的'), o('h2', '主人自己回的', { senderOpenDingTalkId: 'me-open' })] }); await b.start(); const one = await news(b, 1); answer(b.dir, one, '好了'); await until('补来的也交了', () => b.news().some((x) => x.body.includes('关着时来的'))); const all = b.news().map((x) => x.body).join('\n'); assert.match(all, /还没交就关了/); assert.match(all, /关着时来的/); assert.ok(!all.includes('主人自己回的')); assert.ok(b.news().length <= 2); assert.ok(!b.logs().includes('me-open')); silent(b)
})
test('本机机器人回给主人的不交，按名字、按说过的话都认得出；后来这个单聊都不交；别人照交', async () => {
  const b = await pc({}, FAST); await b.open('dm'); b.dws.feed(say('o2o_all', '您好，我是助手', { sender: '小甲助手', conversation_id: 'c-r1' })); b.dws.feed(say('o2o_all', '改了名字再说', { sender: '新名字', conversation_id: 'c-r1' })); b.push('帮我查一下'); const ask = await b.letter(1), said = '这是机器人回答主人的一大段话，足够长了'; answer(b.dir, ask, said); await b.said(1)
  b.dws.feed(say('o2o_all', `**${said}**`, { sender: '不知道叫什么', conversation_id: 'c-r2' })); b.dws.feed(say('o2o_all', '真人说的', { conversation_id: 'c-p' })); const one = await news(b, 1); assert.match(one.subject, /真人说的/); await quiet(1500); assert.equal(b.news().length, 1); assert.match(b.logs(), /不交给 bot：本机机器人回的（按名字认出来的）/); assert.match(b.logs(), /不交给 bot：本机机器人回的（按内容认出来的）/)
})
test('bot 暂停着先攒着，恢复了合成一封；没交成会再交，写进最近问题；聊天关了换一个', async () => {
  const b = await pc({}, FAST); await b.open('dm'); const one = { id: 'b1', name: '小甲' }; bots(b.dir, [{ ...one, paused: true }]); await b.ask('check.run'); b.dws.feed(say('o2o_all', '暂停时第一句')); await quiet(1500); b.dws.feed(say('o2o_all', '暂停时第二句')); await quiet(1500); assert.deepEqual(b.news(), []); assert.match(b.logs(), /bot 暂停着，先攒着/)
  bots(b.dir, [{ ...one, paused: false }]); await b.ask('check.run'); const a = await news(b, 1); assert.match(a.subject, /连发 2 条/); answer(b.dir, a, '好了'); await until('看完了', () => /bot 看完了/.test(b.logs())); writeFileSync(path.join(b.dir, 'closed.txt'), a.chat); b.dws.feed(say('o2o_all', '聊天关了以后')); const c = await news(b, 2); assert.equal(c.asked, 'new'); answer(b.dir, c, '好了'); await until('又看完了', () => b.logs().split('bot 看完了').length > 3)
  writeFileSync(path.join(b.dir, 'fail-send.json'), JSON.stringify({ ok: false, error: { code: 'x', message: '坏了' } })); b.dws.feed(say('o2o_all', '这句先没交成')); await until('最近问题里有', async () => (await b.state()).issues.some((i) => !i.endAt && /没能交给 bot：.*会自动再试/.test(i.msg))); assert.equal(b.sql('SELECT * FROM pending').length, 1); rmSync(path.join(b.dir, 'fail-send.json')); await b.stop(); await b.start(); assert.match((await news(b, 3)).subject, /这句先没交成/)
})
test('事后对一遍：本人名下带 AI 标记、不是插件发的，马上说；说过的不再说', async () => {
  const b = await pc({}, FAST); await b.open('dm'); const at = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '); b.dws.set({ own: [{ openMessageId: 'o1', senderOpenDingTalkId: 'me-open', createTime: at, title: '张三', content: 'x' }, { openMessageId: 'o2', senderOpenDingTalkId: 'me-open', createTime: at, title: '李四', content: '替您回的', messageAiSendFlag: 'DWS' }] })
  b.dws.feed(say('o2o_all', '在不在，有事')); answer(b.dir, await news(b, 1), '好了'); const two = await until('说了', () => b.news()[1], 40000); assert.match(two.subject, /^\d\d:\d\d 有一条带 AI 标记的消息，用你的名义发到了「李四」，不是插件发的$/); assert.match(two.body, /请先把这几句原样告诉主人/); await until('最近问题里有', async () => (await b.state()).issues.some((i) => /有 1 条带 AI 标记的消息用你的名义发出去了/.test(i.msg))); assert.ok(!b.logs().includes('替您回的')); silent(b)
})
test('同一台电脑上换 bot：原来的标签页关掉，新的进新聊天；bot 和机器人是同一个也互不相干', async () => {
  const b = await pc({}, FAST); bots(b.dir, [...BOTS.result.bots.slice(0, 1), { id: 'b3', name: '小丙', paused: false }]); await b.ask('check.run'); await b.open('dm'); b.dws.feed(say('o2o_all', '给小甲的')); const one = await news(b, 1); await b.mode('copilot', 'b3'); await until('换了', async () => (await b.state()).modeBot?.id === 'b3'); assert.ok(!existsSync(path.join(b.dir, `term-${one.from}`))); assert.equal(b.dws.creates(IM + 'o2o_all'), 1)
  b.dws.feed(say('o2o_all', '给小丙的')); const two = await news(b, 2); assert.deepEqual([two.to, two.asked], ['bot:b3', 'new']); b.d.push(ding(b.d.base, '找机器人')); const r = await until('机器人那封', () => b.sent().find((x) => x.subject.includes('找机器人'))); assert.equal(r.to, 'bot:b1'); assert.ok(readFileSync(path.join(b.dir, 'calls.txt'), 'utf8').includes('bot:b3'))
})
