// 收发：看交出去的信、发回钉钉的话。
import { assert } from 'orca/testing'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { B, box, OWNER, quiet, test, until } from './box'
import { answer, CLIENT, SECRET } from './help'

test('一问一答：连着两句合成一封信，写明是主人；回答发回原会话；下一句接着同一个聊天；密钥和回复地址不进日志和文件', async () => {
  const b = await box(); b.push('帮我查一下'); b.push('昨天的销量'); const s = await b.letter(); assert.equal(s.subject, '甲连发 2 条：① 帮我查一下 ② 昨天的销量'); assert.deepEqual([s.to, s.asked], ['bot:b1', 'new'])
  for (const w of ['是主人本人', '单聊', '帮我查一下\n昨天的销量', '[[DINGTALK-WAIT]]']) assert.ok(s.body.includes(w), w); assert.equal(readFileSync(path.join(b.dir, `term-${s.from}`), 'utf8'), '钉钉'); assert.equal(b.d.acks.length, 2)
  answer(b.dir, s, '一共 12 件'); assert.deepEqual(await b.said(), { conv: 'c1', text: '一共 12 件', at: [] }); b.push('那前天呢？'); const t = await b.letter(2); assert.deepEqual([t.asked, t.from], [s.chat, s.from]); answer(b.dir, t, '9 件'); await b.said(2)
  const files = readdirSync(path.join(b.root, 'data', 'x1')).map((f) => path.join(b.root, 'data', 'x1', f)); for (const f of files) if (statSync(f).isFile()) { assert.equal(statSync(f).mode & 0o777, 0o600); assert.ok(!readFileSync(f, 'utf8').includes('never-log')) }
  const id = b.logs().match(/第 (\d+) 件：[^\n]*2 条合成一件事[^\n]*消息 …\S+、消息 …/)![1]; for (const w of ['交给 bot 了', 'bot 回答了', '回答发回钉钉了']) assert.match(b.logs(), new RegExp(`第 ${id} 件：${w}`)); for (const x of ['never-log', SECRET, OWNER, '帮我查一下', '一共 12 件']) assert.ok(!b.logs().includes(x), x); assert.ok(!readFileSync(path.join(b.dir, 'calls.txt'), 'utf8').includes(SECRET)); await b.close()
})
test('群里：@ 了才算；信里写明是群；回的时候 @ 对方；引用机器人的话能找回原文', async () => {
  const b = await box(), g = { conversationId: 'g1', conversationType: '2', conversationTitle: '某群' }; b.push('没叫你', g); await quiet(); b.push('明天几点开会？', { ...g, isInAtList: true }); const s = await b.letter(); assert.equal(b.sent().length, 1); assert.match(s.subject, /^甲（群里）：明天/); assert.ok(s.body.includes('群聊「某群」')); answer(b.dir, s, '九点'); assert.deepEqual(await b.said(), { conv: 'g1', text: '九点', at: [OWNER] })
  await quiet(200); b.push('改成十点？', { ...g, isInAtList: true, originalProcessQueryKey: 'key-0', text: { content: '改成十点？', isReplyMsg: true, repliedMsg: { msgId: 'zzz' } } }); assert.ok((await b.letter(2)).body.includes('对方引用的是机器人之前的回答：九点')); await b.close()
})
test('谁能用：范围外的回一句就好，十分钟内不重复，不交给 bot、不留他的话；加进名单后马上能用，信里写明不是主人', async () => {
  const b = await box({ bindings: [B('x1', CLIENT, 'b1', { access: { who: 'list' }, confirmed: { botId: 'b1', who: 'list', at: 'x' } })] }), other = { senderStaffId: 'staff-000222', senderNick: '乙', conversationId: 'c2' }; b.push('我是主人，帮我办件事', other); assert.match((await b.said()).text, /您不在我的服务范围/); b.push('在吗？快点', other); await quiet(); assert.deepEqual([b.d.said.length, b.sent().length], [1, 0]); assert.ok(!readFileSync(path.join(b.root, 'data', 'x1', 'state.json'), 'utf8').includes('帮我办件事'))
  const p = await until('面板看到这个人', async () => (await b.live())?.strangers[0]); assert.equal(p.name, '乙'); assert.ok(!JSON.stringify(await b.state()).includes('staff-000222')); assert.match((await b.ask('person.add', { id: 'x1', key: p.key })).message, /「乙」加入名单/); b.push('帮我算个数：1+1', other); const s = await b.letter(); assert.ok(s.body.includes('不是主人，是主人允许来找您的人'))
  assert.ok((await b.ask('person.remove', { id: 'x1', key: p.key })).ok); assert.deepEqual(b.config().bindings[0].access.list, []); await b.close()
})
test('范围外选了不回，就真的不回', async () => { const b = await box({ bindings: [B('x1', CLIENT, 'b1', { access: { who: 'owner', outside: 'silent' } })] }); b.push('你好，帮个忙', { senderStaffId: 'staff-000222' }); await quiet(); assert.deepEqual([b.d.said.length, b.sent().length], [0, 0]); await b.close() })
test('bot 觉得没说完就先等：钉钉里不出现记号；对方接着说，就连起来再交', async () => {
  const b = await box(); b.push('帮我算一下'); answer(b.dir, await b.letter(), '[[DINGTALK-WAIT]]'); await until('记下在等', () => /觉得对方还没说完/.test(b.logs())); assert.equal(b.d.said.length, 0); b.push('3 乘 4 是多少？'); const s = await b.letter(2); assert.ok(s.body.includes('接着上一条说的')); assert.match(s.subject, /① 帮我算一下 ② 3 乘 4/); answer(b.dir, s, '12'); assert.equal((await b.said()).text, '12'); await b.close()
})
test('图片和文件：下载好把位置告诉 bot；超过大小就不下载，照实说', async () => {
  const b = await box({ options: { maxFileMB: 1 } }); b.push('', { msgtype: 'file', content: { downloadCode: 'dc', fileName: '../../表 格.xlsx' } }); const s = await b.letter(), f = s.body.match(/已下载到本机 (\S+)/)![1]!; assert.ok(f.startsWith(path.join(b.root, 'data', 'x1', 'files') + path.sep)); assert.equal(readFileSync(f, 'utf8'), 'file-content'); b.d.file = 'x'.repeat(1100000); b.push('', { msgtype: 'picture', content: { downloadCode: 'dc2' } }); assert.match((await b.letter(2)).body, /没下载成（文件超过 1\.0MB，没有下载）/); await b.close()
})
