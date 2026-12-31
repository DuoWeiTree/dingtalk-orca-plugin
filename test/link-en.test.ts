// 机器人收发的英文：信、自动回到钉钉的话、发不成的原因、最近问题；记号不跟语言走；认 bot 回答的地方两种语言一直都认。
// 语言是整个后台共用的一份，所以每个测试用完都换回中文。
import { assert, test } from 'orca/testing'
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { createBinding, type Offer } from '../src/binding'
import { newBinding } from '../src/config'
import { readMessage } from '../src/dingtalk/message'
import { DEFAULTS } from '../src/fields'
import { chatter, createFilter, type Item } from '../src/filter/filter'
import { fallback, WAIT_MARK } from '../src/filter/turns'
import { createLink } from '../src/link'
import { createLog } from '../src/log'
import { bodyOf, colleague, outsider, stripClosing, subjectOf, type Letter } from '../src/orca/mail'
import { canSend, markOf, pickFile, takeFiles } from '../src/outbox'
import { inZh, m, say, setLang, type Lang } from '../src/text'
import { B, folder, tagOf, until } from './box'
import { answer, BOTS, CLIENT, ding, fakeDing, fakeOrca, SECRET, sentTo, tmp } from './help'

const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/, LANGS: Lang[] = ['zh', 'en']
/** 换成英文做一段事，做完（或中途出错）都换回中文。 */
async function inEn(fn: () => void | Promise<void>): Promise<void> { setLang('en'); try { await fn() } finally { setLang('zh') } }
const L = (o: Partial<Letter> = {}): Letter => ({ name: 'Alex', staffId: 's1', isOwner: true, group: false, groupName: '', parts: [{ text: 'hello there', quotes: [], files: [] }], text: 'hello there', follow: false, reminder: false, holdSeconds: 90, fileTag: 'abc123', ...o })
/** 带附件、带引用的一封：附件的叫法、没下载成的原因、引用是怎么找到的，都是「哪一句」。 */
const RICH = (): Letter => L({ isOwner: false, group: true, groupName: 'Sales', follow: true, parts: [{ text: 'see this', files: [{ label: m('dt.label.image'), file: '/tmp/a.png' }, { label: m('dt.label.file', { name: 'a.pdf' }), why: m('dt.media.tooBig', { mb: '1.0' }) }], quotes: [{ found: true, text: 'nine', who: m('history.who.robot'), how: m('history.how.id'), files: [] }, { found: false, text: '', who: '', how: m('history.how.noId'), files: [] }] }] })

test('英文的信：开头、谁发的、规矩、收尾都是英文，没有一个中文字；记号不变；换回中文，一个字不差', async () => {
  await inEn(() => {
    const body = bodyOf(L()), two = [{ text: 'first', quotes: [], files: [] }, { text: 'second', quotes: [], files: [] }]
    assert.equal(body.split('\n')[0], '[Message from DingTalk]'); assert.equal(bodyOf(L({ reminder: true })).split('\n')[0], '[Reminder from DingTalk]')
    assert.equal(subjectOf(L()), 'Alex: hello there'); assert.equal(subjectOf(L({ group: true, parts: two })), 'Alex (in a group) sent 2 messages: ① first ② second'); assert.match(subjectOf(L({ reminder: true })), /^\[Reminder\] Alex waited 90 s with nothing more\. Earlier: hello there$/); assert.match(bodyOf(L({ reminder: true, holdSeconds: 120 })), /\[Alex said in DingTalk\] \(waited 2 min with nothing more\)/)
    for (const w of ['Sender: Alex (the owner in person; DingTalk ID s1,', 'From: a direct message', WAIT_MARK, markOf('abc123', 'path to the file'), '[Alex said in DingTalk]\n> hello there\n\n[Sent back to DingTalk]', '→ Not finished yet', 'up to 20 MB each', '--- Original message ---\nhello there']) assert.ok(body.includes(w), w)
    assert.equal(tagOf({ body } as never), 'abc123') // 测试里、技能里都靠这个样子找发文件的编号
    const rich = bodyOf(RICH()); for (const w of ['From: the group "Sales"', 'This continues the previous message', '[Alex said in a DingTalk group]', 'Image: downloaded to this computer at /tmp/a.png', 'File "a.pdf": couldn\'t be downloaded (The file is over 1.0 MB, so it was not downloaded)', "They quoted the robot's earlier answer: nine", "the original can't be found (DingTalk didn't give a message ID)", 'Files sent to a group can be seen by everyone in it. If such a mark']) assert.ok(rich.includes(w), w)
    assert.ok(rich.includes(colleague()) && colleague().startsWith('This is from a colleague, not the owner. Do not use')); assert.ok(bodyOf(L({ isOwner: false, staffId: '' })).includes(outsider()) && /DingTalk ID none, not in this organization/.test(bodyOf(L({ isOwner: false, staffId: '' }))))
    assert.match(bodyOf(L({ fileTag: '' })), /can only receive text/); assert.ok(!bodyOf(L({ fileTag: '' })).includes('DINGTALK-FILE'))
    for (const x of [body, rich, bodyOf(L({ reminder: true })), bodyOf(L({ isOwner: false, staffId: '', fileTag: '' })), subjectOf(RICH()), subjectOf(L({ reminder: true })), fallback()]) assert.ok(!CJK.test(x), x.split('\n').find((l) => CJK.test(l)))
    assert.equal(bodyOf(JSON.parse(JSON.stringify(RICH())) as Letter), rich) // 附件和引用是跟着消息存下来的，读回来写出的信一样
  })
  const zh = bodyOf(RICH()); assert.equal(bodyOf(L()).split('\n')[0], '【钉钉转来的消息】'); assert.equal(fallback(), '您要我做什么？请再说具体一点。'); assert.equal(subjectOf(L({ group: true })), 'Alex（群里）：hello there')
  for (const w of ['来自：群聊「Sales」，群里的人都看得到您的回答', '【Alex在群里在钉钉说】', '图片：已下载到本机 /tmp/a.png', '文件「a.pdf」：没下载成（文件超过 1.0MB，没有下载），您看不到内容，请如实告诉对方', '对方引用的是机器人之前的回答：nine', '找不到原文（钉钉没给编号）']) assert.ok(zh.includes(w), w)
  // 旧版存下的附件和引用是写好的中文：照原样，不丢
  const old = bodyOf(L({ parts: [{ text: 'x', files: [{ label: '文件「旧.pdf」', why: '下载出错' }], quotes: [{ found: true, text: '九点', who: '机器人之前的回答', how: '按消息编号', files: [] }] }] })); assert.ok(old.includes('文件「旧.pdf」：没下载成（下载出错）') && old.includes('对方引用的是机器人之前的回答：九点'))
})

test('收尾格式：中文、英文的写法一直都认，不看现在是哪种语言；信是一种语言、回答用另一种格式也认；照信里抄出来的格式一定认得', () => {
  try {
    for (const lang of LANGS) {
      setLang(lang)
      assert.deepEqual(stripClosing('【甲在钉钉说】\n> 你好\n\n【发回钉钉】\n您好'), { text: '您好', stripped: true }); assert.deepEqual(stripClosing('[Alex said in DingTalk]\n> hello\n\n[Sent back to DingTalk]\nHi there'), { text: 'Hi there', stripped: true })
      assert.deepEqual(stripClosing('【甲在群里在钉钉说】（等了 90 秒没有下文）\n> 你好\n\n【发回钉钉】\n好\n的'), { text: '好\n的', stripped: true }); assert.deepEqual(stripClosing('  [Alex said in a DingTalk group] (waited 90 s with nothing more)\n> hello\n\n[Sent back to DingTalk]\nline one\nline two'), { text: 'line one\nline two', stripped: true })
      assert.deepEqual(stripClosing('[Alex said in DingTalk]\n> hello\n\n【发回钉钉】\n好的'), { text: '好的', stripped: true }); assert.deepEqual(stripClosing('【甲在钉钉说】\n> 你好\n\n[Sent back to DingTalk]\nOK'), { text: 'OK', stripped: true }) // 两种混着写的
      for (const wait of ['【甲在钉钉说】\n> 帮我算一下\n\n→ 还没说完，先等。没有往钉钉发东西。', '[Alex said in DingTalk]\n> work this out\n\n→ Not finished yet, so waiting. Nothing was sent to DingTalk.', '[Alex said in DingTalk]\n> work this out\n\n→ 还没说完，先等。', '【甲在钉钉说】\n> 帮我算一下\n\n→ Not finished yet']) assert.deepEqual(stripClosing(wait), { text: WAIT_MARK, stripped: true }, wait)
      for (const plain of ['普通回答', 'An ordinary answer', '[Sent back to DingTalk]\nno header above', '【发回钉钉】\n上面没有开头', 'He said in DingTalk that it is fine.\n[Sent back to DingTalk]\nok', '[Alex said in DingTalk]\n> hello\n\n[Sent back to DingTalk]\n', WAIT_MARK]) assert.deepEqual(stripClosing(plain), { text: plain, stripped: false }, plain)
    }
    // 从每种语言写出的信里把收尾那几行抄出来，照着回答：文字表里的格式改了、认的地方没跟上，这里会失败
    for (const lang of LANGS) for (const other of LANGS) for (const group of [false, true]) for (const reminder of [false, true]) {
      setLang(lang); const lines = bodyOf(L({ group, reminder })).split('\n'), i = lines.findIndex((x) => x.startsWith('> ')); let j = i; while (lines[j]!.startsWith('>')) j++
      const head = lines[i - 1]!, quoted = lines.slice(i, j).join('\n'), sent = lines[j + 1]!, waiting = reminder ? '' : lines[j + 5]!; assert.ok(head.includes('Alex') && sent && (reminder || waiting.startsWith('→')), `${lang} ${head} / ${sent} / ${waiting}`)
      setLang(other); assert.deepEqual(stripClosing(`${head}\n${quoted}\n\n${sent}\nthe answer 回答`), { text: 'the answer 回答', stripped: true }, `${lang}→${other} ${head}`)
      if (waiting) assert.deepEqual(stripClosing(`${head}\n${quoted}\n\n${waiting}`), { text: WAIT_MARK, stripped: true }, `${lang}→${other} ${waiting}`)
    }
  } finally { setLang('zh') }
})

test('认消息、合并、挑文件：英文界面下标注和原因是英文；记号、照着认的词、日志里的原因不跟语言走', async () => {
  let n = 0; const M = (text: string, o: Partial<Item> = {}): Item => ({ id: `e${++n}`, conversationId: 'c', isGroup: false, mentionsMe: false, text, hasMedia: false, senderKey: 's', senderName: 'Alex', quoted: false, ...o }), raw = { msgId: 'a', conversationId: 'c', senderStaffId: 's' }
  await inEn(async () => {
    const img = readMessage({ ...raw, msgtype: 'picture', content: { downloadCode: 'd' } }), file = readMessage({ ...raw, senderStaffId: '', senderId: 'out', msgtype: 'file', content: { downloadCode: 'd', fileName: 'a.pdf' } }); assert.ok(typeof img === 'object' && typeof file === 'object')
    assert.deepEqual([img.text, img.sender.name, say(img.attach[0]!.label), inZh(img.attach[0]!.label)], ['[Image]', 'No name', 'Image', '图片']); assert.deepEqual([file.text, say(file.attach[0]!.label), file.sender.key], ['[File: a.pdf]', 'File "a.pdf"', '外部:out']) // 区分人的记号是存下来的，不能变
    assert.equal((readMessage({ ...raw, msgtype: 'audio', content: { recognition: 'hi' } }) as { text: string }).text, '[Voice] hi'); assert.equal((readMessage({ ...raw, msgtype: 'video', content: {} }) as { text: string }).text, '[Video]'); assert.equal((readMessage({ ...raw, msgtype: 'card', content: { title: 'T' } }) as { text: string }).text, '[card message] T'); assert.match(String(readMessage({ msgtype: 'text' })), /缺 msgId.*发送人/)
    assert.deepEqual(['[Image]', '[File: a.pdf]', '[图片]', 'Thanks!', 'thank you', 'Got it.', '好的', 'thanks for the file, one more thing'].map(chatter), [false, false, false, true, true, true, true, false])
    const why: string[] = [], f = createFilter({}, (_m, w) => why.push(w)); f.push(M('thank you'), 0); f.push(M('Good morning'), 0); f.tick(120000); assert.deepEqual(why, ['只是客套话', '只打了招呼，没说事']); f.push(M('good morning'), 200000); f.push(M('check the stock'), 230000); assert.equal(f.tick(240000)[0]!.text, 'good morning\ncheck the stock')
    f.push(M('that is all, thanks'), 300000); assert.equal(f.tick(302600).length, 1) // 英文里明显说完了的，也等短一点
    const dir = tmp(), box = folder(dir), pick = async (x: string): Promise<string> => { const r = await pickFile(box, x); return r.ok ? `ok ${r.rel}` : say(r.why) }
    assert.equal(await pick('out/x.txt'), "DingTalk doesn't support sending this kind of file (.txt). These can be sent: jpg, jpeg, png, gif, bmp, pdf, doc, docx, xlsx, zip, rar"); assert.equal(await pick('../secret.pdf'), "It isn't in this bot's own folder, so it can't be sent"); assert.equal(await pick('out/none.pdf'), "The file wasn't found"); assert.equal(await pick('SOUL.md'), "It's one of this bot's own settings or notes, so it can't be sent")
    const r = await pickFile(box, 'out/空.pdf'); assert.ok(!r.ok); assert.deepEqual([say(r.why), inZh(r.why)], ["It's empty", '它是空的'])
    assert.equal(canSend(), 'images (jpg, jpeg, png, gif, bmp) and files (pdf, doc, docx, xlsx, zip, rar), up to 20 MB each, at most 5 at a time')
    assert.deepEqual(takeFiles(`Here you go\n${markOf('ab12cd', 'out/a.png')}`, 'ab12cd'), { text: 'Here you go', files: ['out/a.png'], odd: false }); assert.equal(markOf('ab12cd', 'a.png'), '[[DINGTALK-FILE-ab12cd: a.png]]'); assert.equal(WAIT_MARK, '[[DINGTALK-WAIT]]')
  })
  assert.equal(canSend(), '图片（jpg、jpeg、png、gif、bmp）和文件（pdf、doc、docx、xlsx、zip、rar），每个最大 20 MB，一次最多 5 个'); assert.equal((readMessage({ ...raw, msgtype: 'picture', content: {} }) as { text: string }).text, '[图片]')
})

/** 不经过整个后台，直接起一个连接：语言由测试自己定。 */
async function linkOf(o: object = {}) {
  const dir = tmp(), d = await fakeDing(), b = { ...newBinding('x1'), ...B('x1', CLIENT, 'b1'), ...o } as ReturnType<typeof newBinding>, said: string[] = [], owners: unknown[] = []; b.access = { ...newBinding().access }
  const l = createLink({ binding: b, clientSecret: SECRET, dir: path.join(dir, 'x1'), options: { ...DEFAULTS, apiBase: d.base, scanBase: d.base, quietSeconds: 1, orcaCli: fakeOrca(dir, BOTS) }, botName: 'Kit', log: createLog((x) => said.push(x)), hooks: { read: async () => null, keep: async () => {} }, onChange: () => {}, onOwner: (x) => owners.push(x), whois: async () => ({ is: 'unknown', why: '没登录' }), saying: () => {}, onPaused: () => {}, unnamed: () => false, settleMs: 100 })
  await until('连上', () => d.live.size)
  const alex = { senderNick: 'Alex' }
  return { dir, d, l, owners, logs: () => said.join('\n'), push: (text: string, x = {}) => d.push(ding(d.base, text, { ...alex, ...x })), letter: (k: number) => until(`第 ${k} 封信`, () => sentTo(dir)[k - 1]), said: (k: number) => until(`钉钉里第 ${k} 句`, () => d.said[k - 1]), close: async () => { await l.stop(); d.close() } }
}

test('英文界面收发：信、标签页、发回钉钉的话、发不成的原因、最近问题都是英文；日志还是中文；中英两种收尾格式都去得掉', async () => {
  setLang('en'); const x = await linkOf()
  try {
    x.push('what is one?'); const s = await x.letter(1); assert.equal(s.subject, 'Alex: what is one?'); assert.equal(s.body.split('\n')[0], '[Message from DingTalk]'); assert.ok(!CJK.test(s.body), s.body.split('\n').find((l) => CJK.test(l))); assert.equal(readFileSync(path.join(x.dir, `term-${s.from}`), 'utf8'), 'DingTalk')
    answer(x.dir, s, '[Alex said in DingTalk]\n> what is one?\n\n[Sent back to DingTalk]\nOne.'); assert.equal((await x.said(1)).text, 'One.')
    x.push('and two?'); const s2 = await x.letter(2); answer(x.dir, s2, '【Alex在钉钉说】\n> and two?\n\n【发回钉钉】\nTwo.'); assert.equal((await x.said(2)).text, 'Two.') // 信是英文写的，bot 用了中文的格式
    folder(x.dir, 'b1'); x.push('send me the report.'); const s3 = await x.letter(3); answer(x.dir, s3, `${markOf(tagOf(s3), 'out/none.pdf')}\n${markOf(tagOf(s3), '../secret.pdf')}`); assert.equal((await x.said(3)).text, '"none.pdf" wasn\'t sent. The file wasn\'t found.\n"secret.pdf" wasn\'t sent. It isn\'t in this bot\'s own folder, so it can\'t be sent.')
    x.push('and three?'); const s4 = await x.letter(4); rmSync(path.join(x.dir, `term-${s4.from}`)); assert.equal((await x.said(4)).text, "Sorry, that last message didn't go through. Send it again.")
    const trouble = await until('最近问题', () => x.l.status().trouble); assert.equal(say(trouble.text, 'en'), 'The "DingTalk" tab in Orca was closed, so pending answers can\'t arrive. The senders were asked to send again'); assert.equal(inZh(trouble.text), 'Orca 里的「钉钉」标签页被关了，正在等的回答收不到，已经请对方再发一次'); assert.equal((JSON.parse(JSON.stringify(trouble.text)) as { k: string }).k, 'link.wrong.deskClosed') // 交给面板的是「哪一句」，不是写好的字
    assert.ok(!CJK.test(x.d.said.map((y) => y.text).join('\n'))); const logs = x.logs(); for (const w of ['没做成：Orca 里的「钉钉」标签页被关了', '「请再发一次」发回钉钉了', '文件没发成：Alex（主人）要的', '没有交给钉钉：没有找到这个文件', '回答里夹着给主人检查用的格式，已去掉']) assert.ok(logs.includes(w), w); assert.ok(!/was closed|wasn't sent|The file wasn't found|Sorry/.test(logs))
  } finally { setLang('zh'); await x.close() }
})

test('信是中文写的、回答前换成了英文：bot 照中文格式回答，照样认；之后的话照新的语言说', async () => {
  const x = await linkOf()
  try {
    x.push('一是什么？'); const s = await x.letter(1); assert.equal(s.body.split('\n')[0], '【钉钉转来的消息】'); assert.equal(readFileSync(path.join(x.dir, `term-${s.from}`), 'utf8'), '钉钉')
    setLang('en'); answer(x.dir, s, '【Alex在钉钉说】\n> 一是什么？\n\n【发回钉钉】\n是一。'); assert.equal((await x.said(1)).text, '是一。')
    x.push('and two?'); const s2 = await x.letter(2); assert.equal(s2.body.split('\n')[0], '[Message from DingTalk]'); assert.equal(s2.from, s.from) // 标签页还是原来那个，不因为换了语言另开
    setLang('zh'); answer(x.dir, s2, '[Alex said in DingTalk]\n> and two?\n\n[Sent back to DingTalk]\nTwo.'); assert.equal((await x.said(2)).text, 'Two.') // 反过来：信是英文写的，回答时已经换回中文
    x.push('三呢？'); const s3 = await x.letter(3); rmSync(path.join(x.dir, `term-${s3.from}`)); assert.equal((await x.said(3)).text, '抱歉，刚才那句没处理成，请再发一次。')
    setLang('en'); assert.match(say(x.l.status().trouble!.text), /^The "DingTalk" tab in Orca was closed/) // 正显示着的最近问题跟着换
  } finally { setLang('zh'); await x.close() }
})

test('认主人的口令：英文界面给 BIND- 开头的，两种开头一直都认；没认成、认成了，照当时的语言回', async () => {
  const M = (text: string, o = {}) => ({ text, isGroup: false, staffId: 's1', name: 'Alex', ...o }), why = (o: Offer) => (o.kind === 'ignored' ? o.why : o.kind)
  try {
    setLang('en'); const b = createBinding(() => 0), en = b.start().code; assert.match(en, /^BIND-[A-Z2-9]{8}$/)
    const miss = b.offer(M('bind-aaaaaaaa')); assert.deepEqual([say(why(miss)), inZh(why(miss))], ['Wrong code', '口令不对']); assert.equal(say(why(b.offer(M('hello')))), "That isn't a code"); assert.equal(say(why(b.offer(M('绑定-AAAAAAAA', { isGroup: true })))), "Send the code in a direct message. Group messages don't count")
    setLang('zh'); assert.equal(b.offer(M(` ${en.toLowerCase()} `)).kind, 'bound') // 英文界面给的口令，换回中文以后还认
    const zh = b.start().code; assert.match(zh, /^绑定-[A-Z2-9]{8}$/); setLang('en'); assert.equal(b.offer(M(zh)).kind, 'bound'); assert.equal(say(why(b.offer(M(zh)))), 'Not waiting for a code')
    const x = await linkOf({ owner: null })
    try {
      const code = x.l.ask().code; assert.match(code, /^BIND-/); x.push('bind-wrong999'); assert.equal((await x.said(1)).text, 'Not recognized. Wrong code.'); x.push(code.toLowerCase()); assert.equal((await x.said(2)).text, "Recognized: you're the owner. You can message me directly now."); assert.equal((x.owners.at(-1) as { name: string }).name, 'Alex')
      assert.match(x.logs(), /认主人的口令没对上：口令不对/); assert.match(x.logs(), /认主人的结果发回钉钉了/)
    } finally { await x.close() }
  } finally { setLang('zh') }
})
