// 往钉钉发图片和文件：哪些能发、发不成怎么说。
import { assert, test as plain } from 'orca/testing'
import { linkSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { missing, sortOf } from '../src/dingtalk/api'
import { markOf, pickFile, takeFiles } from '../src/outbox'
import { inZh } from '../src/text'
import { box, folder, mark, OWNER, quiet, test, until } from './box'
import { answer, tmp } from './help'
plain('哪些能发：先解开链接再判断；外面的、自己的设置和笔记、隐藏的、硬链接、不支持的、空的、太大的都不发', async () => {
  const dir = tmp(), f = folder(dir), pick = async (x: string) => { const r = await pickFile(f, x); return r.ok ? `发 ${r.rel} ${r.data}` : inZh(r.why) }
  assert.equal(await pick('out/图.png'), `发 ${path.join('out', '图.png')} PNG`); assert.equal(await pick(path.join(f, 'out/表.xlsx')), `发 ${path.join('out', '表.xlsx')} XLSX`); assert.match(await pick('out/same.xlsx'), /^发 .*表\.xlsx/) // 链接指向里面的，可以
  for (const x of ['../secret.pdf', 'out/../../secret.pdf', path.join(dir, 'secret.pdf'), 'out/link.pdf', 'out/up/secret.pdf', '/etc/passwd', '../没有这个.pdf', '~/x.pdf', '.', '..']) assert.match(await pick(x), /不在这个 bot 自己的文件夹里/, x)
  for (const x of ['SOUL.md', 'bot.json', 'memory/a.pdf', 'out/note.pdf', 'skills/b.zip', '.claude/c.pdf']) assert.match(await pick(x), /自己的设置或笔记/, x)
  linkSync(path.join(dir, 'secret.pdf'), path.join(f, 'out/hard.pdf')); assert.match(await pick('out/hard.pdf'), /同一份/)
  assert.match(await pick('out/x.txt'), /不支持发这种文件（\.txt）/); assert.match(await pick('out/空.pdf'), /空的/); assert.match(await pick('out/没有.pdf'), /没有找到/); assert.match(await pick('out'), /不是一个文件/)
  writeFileSync(path.join(f, 'big.pdf'), 'x'); truncateSync(path.join(f, 'big.pdf'), 20 * 1048576 + 1); assert.match(await pick('big.pdf'), /太大了（20\.0 MB），钉钉最多收 20 MB/)
})
plain('记号：单独一行、编号对才算；对方抄来的、编号不对的当普通文字', () => {
  assert.deepEqual(takeFiles(`好了\n\n${markOf('ab12cd', 'out/a.png')}\n- \`${markOf('ab12cd', '"b c.pdf"')}\`\n${markOf('ab12cd', 'out/a.png')}\n请看`, 'ab12cd'), { text: '好了\n\n请看', files: ['out/a.png', 'b c.pdf'], odd: false })
  for (const x of ['[[DINGTALK-FILE: a.png]]', markOf('ffffff', 'a.png'), `您说的 ${markOf('ab12cd', 'a.png')} 是什么`]) assert.deepEqual(takeFiles(x, 'ab12cd'), { text: x, files: [], odd: true })
})
plain('分得清「没有权限」和别的：钉钉的几种说法都认得，缺哪一项也说得出', () => {
  for (const [s, c, m, w] of [[403, 'Forbidden.AccessDenied.AccessTokenPermissionDenied', '应用尚未开通所需的权限：[qyapi_robot_sendmsg]', 'norights'], [200, '60011', '没有调用该接口的权限', 'norights'], [400, 'chatbotId.notAllow.sendOTO', '不允许主动发单聊', 'norights'], [403, 'Forbidden.AccessDenied.QpsLimitForApi', '', 'busy'], [400, 'send.too.fast', '限流错误', 'busy'], [400, 'ip.not.match', 'IP不匹配，无权限', 'other'], [400, 'invalid.openConversationId', '无效', 'other'], [500, 'system.error', '', 'unsure']] as const) assert.equal(sortOf(s, c, m), w, c)
  assert.equal(missing('应用尚未开通所需的权限：[qyapi_robot_sendmsg]，点击链接申请'), 'qyapi_robot_sendmsg'); assert.equal(missing('不行'), '')
})
test('单聊要一张图、一个文件：文字照发、记号不露出来；上传后发给他；日志写清谁要的、哪个、多大、多久；引用它能找回来', async () => {
  const b = await box(); folder(b.dir); b.push('把图和表发我。'); const s = await b.letter(); for (const w of ['只能发您自己文件夹里的', 'SOUL.md', '不要照抄', '每个最大 20 MB']) assert.ok(s.body.includes(w), w); assert.ok(!s.body.includes('群里的人都看得到'))
  answer(b.dir, s, `给您。\n${mark(s, 'out/图.png')}\n${mark(s, 'out/表.xlsx')}`); await until('两个文件', () => b.d.files.length === 2); assert.deepEqual(b.d.said.map((x) => x.text), ['给您。']); assert.deepEqual(b.d.uploads, [{ type: 'image', name: '图.png', body: 'PNG' }, { type: 'file', name: '表.xlsx', body: 'XLSX' }])
  assert.deepEqual(b.d.files, [{ conv: OWNER, key: 'sampleImageMsg', param: { photoURL: '@media-1' }, robotCode: 'r' }, { conv: OWNER, key: 'sampleFile', param: { mediaId: '@media-2', fileName: '表.xlsx', fileType: 'xlsx' }, robotCode: 'r' }])
  assert.match(await until('日志', () => b.logs().match(/第 \d+ 件：文件发成了：甲（主人）要的，out.表\.xlsx，4 字节，发到单聊，\d+ms/)?.[0]), /表/); assert.ok(!b.logs().includes('never-log')); await quiet(300); assert.equal(b.d.said.length, 1)
  b.push('这个再改改', { originalProcessQueryKey: 'file-key-1', text: { content: '这个再改改', isReplyMsg: true, repliedMsg: { msgId: 'zz' } } }); assert.match((await b.letter(2)).body, /\[文件：表\.xlsx\][\s\S]*已下载到本机 .*表\.xlsx/); await b.close()
})
test('群里：信里提醒群里的人都看得到；文件发到群；发不成的逐个说原因，不装作发了', async () => {
  const b = await box(); folder(b.dir); b.push('发我', { conversationId: 'g1', conversationType: '2', conversationTitle: '某群', isInAtList: true, text: { content: '把表和别的都发我。' } }); const s = await b.letter(); assert.ok(s.body.includes('群里的人都看得到。对方'))
  answer(b.dir, s, ['都在这。', 'out/表.xlsx', '../secret.pdf', 'out/link.pdf', 'memory/a.pdf', 'out/没有.pdf', 'out/图.png'].map((x, i) => (i ? mark(s, x) : x)).join('\n')); const t = (await b.said(2)).text; assert.deepEqual(b.d.files.map((x) => x.conv), ['g1']); assert.deepEqual(b.d.uploads.map((x) => x.name), ['表.xlsx'])
  assert.match(t, /「secret\.pdf」没发成：它不在这个 bot 自己的文件夹里/); assert.match(t, /「link\.pdf」没发成：它不在/); assert.match(t, /「a\.pdf」没发成：它是这个 bot 自己的设置或笔记/); assert.match(t, /「没有\.pdf」没发成：没有找到/); assert.match(t, /「图\.png」没发成：一次最多发 5 个/); assert.ok(!t.includes(b.dir)); assert.ok(!b.logs().includes('OUTSIDE')); assert.match(b.logs(), /文件没发成：甲（主人）要的，\.\.[^，]*secret\.pdf，群里，没有交给钉钉/); await b.close()
})
test('钉钉不让发：没有权限的，面板说缺哪项、去哪开；别的原因分开说；说不准的不重发；令牌失效换一个再发', async () => {
  const b = await box(); folder(b.dir); let n = 1; const go = async (): Promise<string> => { const k = b.d.said.length; b.push(`第 ${n} 次发我。`); const s = await b.letter(n++); answer(b.dir, s, mark(s, 'out/表.xlsx')); return (await b.said(k + 1)).text }, trouble = async (re: RegExp): Promise<string> => (await until(`面板 ${re}`, async () => { const t = (await b.live())?.trouble?.text; return t && re.test(t) && t }))
  b.d.sendFile = () => ({ code: 403, body: { code: 'Forbidden.AccessDenied.AccessTokenPermissionDenied', message: '应用尚未开通所需的权限：[qyapi_robot_sendmsg]' } }); assert.match(await go(), /还没有发文件的权限，要请主人处理/); await trouble(/没有权限.*「qyapi_robot_sendmsg」/); assert.match(b.logs(), /原因分类：没有权限，错误码 Forbidden\S+，钉钉说：应用尚未开通/)
  b.d.upload = () => ({ code: 200, body: { errcode: 88, sub_code: '60011', sub_msg: '没有调用该接口的权限' } }); await go(); await trouble(/没有权限.*60011/)
  b.d.upload = () => ({ code: 200, body: { errcode: 40004, errmsg: '不合法的媒体文件类型' } }); assert.match(await go(), /不合法的媒体文件类型/); await trouble(/不是权限问题.*40004/)
  let k = 0; b.d.upload = () => (++k === 1 ? { code: 200, body: { errcode: 40014, errmsg: '不合法的 access_token' } } : { code: 200, body: { errcode: 0, media_id: '@m' } }); let sends = 0; b.d.sendFile = () => { sends++; return { code: 500, body: { code: 'system.error' } } }; assert.match(await go(), /可能其实收到了，所以没有重发/); assert.deepEqual([k, sends], [2, 1])
  b.d.sendFile = () => ({ code: 200, body: { invalidStaffIdList: [OWNER] } }); assert.match(await go(), /找不到对方/); await b.close()
})
