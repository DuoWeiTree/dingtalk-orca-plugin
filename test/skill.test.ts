// 给 AI 的技能：不点「安装」一个字都不写；装了以后插件在运行就在，停了就收走，再启动装回；只动自己放的，被人改过的留给他；上次没收走的、旧版留下的，启动时收走或换新。
import { assert } from 'orca/testing'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createSkill, MARK, same, SKILL } from '../src/skill'
import { until } from './box'
import { pc, say, test } from './events-box'
import { seen, tmp } from './help'
import zh from '../src/ui/i18n/zh.js'
import en from '../src/ui/i18n/en.js'
const HOME = process.env.HOME!, AG = path.join(HOME, '.agents/skills'), CL = path.join(HOME, '.claude/skills'), BOTH = [AG, CL].map((d) => path.join(d, SKILL)), SRC = path.resolve('skills', SKILL), OTHERS = path.join(AG, 'dingtalk-chat/SKILL.md')
const fresh = (claude = true): void => { for (const d of ['.agents', '.claude']) rmSync(path.join(HOME, d), { recursive: true, force: true }); if (claude) mkdirSync(CL, { recursive: true }); mkdirSync(path.dirname(OTHERS), { recursive: true }); writeFileSync(OTHERS, '别人的') }
const there = (p: string): boolean => { try { lstatSync(p); return true } catch { return false } }, links = (): (string | null)[] => BOTH.map((p) => (there(p) ? readlinkSync(p) : null)), kept = (): void => assert.equal(readFileSync(OTHERS, 'utf8'), '别人的')
const refuse = (): never => { throw Object.assign(new Error('不许'), { code: 'EPERM' }) }
/** 一台电脑：自己的设置文件夹 root，这一版的源文件 src。one 是一次启动。 */
function pcs(link?: (s: string, a: string) => void) {
  const root = tmp(), src = path.join(tmp(), SKILL), said: string[] = [], log = { say: (s: string) => said.push(s) } as never; cpSync(SRC, src, { recursive: true })
  const one = (from = src, by = link) => { const s = createSkill({ log, ...(by && { link: by }) }), put = (items: { name: string; src: string }[]) => s.settle(path.join(root, 'skill.json'), path.join(root, 'skill'), items); return { ...s, place: () => put([{ name: SKILL, src: from }]), clear: () => put([]) } }
  return { root, src, one, said: () => said.join('\n'), record: () => (existsSync(path.join(root, 'skill.json')) ? JSON.parse(readFileSync(path.join(root, 'skill.json'), 'utf8')) as Record<string, string> : null) }
}

const ON = (root: string): void => writeFileSync(path.join(root, 'ai-skill.json'), '\uFEFF{"install": true}\n'), CHAT = path.join(AG, 'dingtalk-chat'), MAIL = path.join(AG, 'dingtalk-mail'), choice = (root: string): string | null => (existsSync(path.join(root, 'ai-skill.json')) ? readFileSync(path.join(root, 'ai-skill.json'), 'utf8') : null)
const tree = (d: string): string[] => (existsSync(d) ? readdirSync(d, { recursive: true, encoding: 'utf8' }).sort() : [])
test('刚装好：启动、检查、登录着，都不往技能文件夹里写；点「安装」两批一起放，点「移除」只收自己放的', async () => {
  fresh(); const was = [tree(AG), tree(CL)], b = await pc({}, {}, 'new'); await until('检查完', async () => (await b.state()).checkedAt); await b.ask('check.run'); const s = (await b.state()).ai; assert.deepEqual([s.on, s.asked, tree(AG), tree(CL), choice(b.root), b.dws.did('skill')], [false, false, ...was, null, []]); assert.deepEqual(s.where.map((w) => w.dir), [AG, CL]); assert.ok(s.where[0]!.names.includes(SKILL) && s.where[0]!.names.includes('dingtalk-wiki'))
  const r = seen(await b.ask('ai.set', { install: true })) as { ok: boolean; message: string }; assert.deepEqual(r, { ok: true, message: 'AI 技能已安装' }); assert.equal(choice(b.root), '{"install":true}'); assert.deepEqual(links(), [SRC, SRC]); assert.equal(readFileSync(path.join(MAIL, 'SKILL.md'), 'utf8'), 'dws 的 dingtalk-mail'); assert.ok(there(path.join(CL, 'dingtalk-chat'))); kept(); if (process.platform !== 'win32') for (const f of ['', ...tree(path.join(b.root, 'dws-skills'))]) assert.equal(statSync(path.join(b.root, 'dws-skills', f)).mode & 0o077, 0, f)
  const v = (await b.state()).ai; assert.deepEqual([v.on, v.kept, v.bad, v.noDws, v.where[0]!.names], [true, [OTHERS.replace('/SKILL.md', '')], [], false, [SKILL, 'dingtalk-chat', 'dingtalk-mail']]); assert.deepEqual(b.dws.did('skill'), ['skill setup --yes --target agents | direct,zh']); assert.ok(readFileSync(path.join(path.dirname(b.dws.cli), 'state.home'), 'utf8').split(/\s+/).filter(Boolean).every((x) => x.startsWith(b.root))) // dws 只写得到插件自己的文件夹
  assert.ok((await b.ask('ai.set', { install: false }) as { ok: boolean }).ok); assert.equal(choice(b.root), '{"install":false}'); assert.deepEqual([tree(AG), tree(CL)], was); assert.ok(!existsSync(path.join(b.root, 'dws-skills')) && !existsSync(path.join(b.root, 'skill.json'))); const e = (await b.state()).ai; assert.deepEqual([e.on, e.asked], [false, true]); kept()
})
test('预先写好 ai-skill.json 的：启动就装；换模式都还在；停了就收走，而且最先收；再启动照记着的装回，不用再叫 dws；全部删除以后收走，也忘掉', async () => {
  fresh(); const b = await pc({}, {}, 'new', ON); await until('放好了', () => links().every((l) => l === SRC) && there(MAIL)); assert.equal((await b.state()).mode, 'off')
  await b.mode('copilot'); await b.is('todo', 'on'); await b.mode('off'); await until('默认', async () => (await b.state()).mode === 'off'); assert.deepEqual(links(), [SRC, SRC]); rmSync(BOTH[0]!); await b.ask('check.run'); await until('补上了', () => links()[0] === SRC)
  const going = b.stop(); assert.deepEqual([...links(), there(MAIL)], [null, null, false], '一叫停就要收走，不等别的收尾'); await going; assert.ok(!existsSync(path.join(b.root, 'skill.json'))); assert.match(b.logs(), /技能收走了/); kept()
  await b.start(); await until('又放好了', () => links().every((l) => l === SRC) && there(MAIL)); assert.equal(b.dws.did('skill').length, 1); await b.ask('wipe.all', { agreed: true }); assert.deepEqual([...links(), there(MAIL), choice(b.root)], [null, null, false, null]); await b.stop(); kept()
})
test('还没有 dws：先放插件自己的；dws 的技能拿不出来：界面和最近问题里写得到，好了重试就补上', async () => {
  fresh(); const b = await pc({ badSkill: true }, {}, 'new', ON); const s = await until('说没成', async () => { const x = seen(await b.state()); return x.ai.bad.length && x }); assert.match(s.ai.bad[0]!.why, /技能拿不出来/); assert.equal(s.ai.bad[0]!.path, 'dingtalk-*'); assert.deepEqual(links(), [SRC, SRC]); assert.ok(!there(MAIL)); await until('写进问题', async () => seen(await b.state()).issues.some((i) => i.source === 'AI 技能' && !i.endAt && /技能拿不出来/.test(i.msg))); assert.match(b.logs(), /从 dws 拿技能失败：.*退出码 2/)
  b.dws.set({ badSkill: false }); await b.ask('ai.set', { install: true }); assert.ok(there(MAIL)); assert.deepEqual((await b.state()).ai.bad, []); await b.close()
  fresh(); const c = await pc({}, {}, 'new'), cfg = path.join(c.root, 'config.json'), was = readFileSync(cfg, 'utf8'); writeFileSync(cfg, was.replace(JSON.stringify(c.dws.cli), JSON.stringify('/没有/dws'))); await c.ask('ai.set', { install: true }); const v = (await c.state()).ai; assert.deepEqual([v.on, v.noDws, v.bad], [true, true, []]); assert.deepEqual(links(), [SRC, SRC]); assert.ok(!there(MAIL)); writeFileSync(cfg, was); await c.ask('check.run'); await until('有了 dws 就补上', () => there(MAIL))
})
test('ai-skill.json 读不懂：按没装处理，说得出来', async () => {
  fresh(); const b = await pc({}, {}, 'new', (r) => writeFileSync(path.join(r, 'ai-skill.json'), '{"install": "yes"}')); await until('说读不懂', async () => seen(await b.state()).issues.some((i) => /ai-skill\.json/.test(i.msg))); assert.deepEqual(links(), [null, null]); assert.match(b.logs(), /按没装处理：.*没有写 install/); assert.equal(choice(b.root), '{"install": "yes"}')
})
test('放好以后被人改过的不收：留成一份真的文件夹，以后也不再动它；没改的照收；上次被强行结束的也认得出', async () => {
  fresh(); const b = await pc({}, {}, 'new', ON), F = path.join(MAIL, 'SKILL.md'); await until('放好了', () => there(MAIL) && links().every(Boolean)); await until('弄完', async () => !(await b.state()).ai.busy); writeFileSync(F, '我改过'); writeFileSync(path.join(CL, 'dingtalk-chat/我加的.md'), 'x'); await b.stop()
  assert.ok(!lstatSync(MAIL).isSymbolicLink()); assert.equal(readFileSync(F, 'utf8'), '我改过'); assert.ok(existsSync(path.join(CL, 'dingtalk-chat/我加的.md'))); assert.deepEqual(links(), [null, null]); assert.match(b.logs(), /技能被人改过，不收，留成一份真的文件夹/); kept()
  await b.start(); await until('又放好了', () => links().every((l) => l === SRC)); await until('弄完', async () => !(await b.state()).ai.busy); assert.equal(readFileSync(F, 'utf8'), '我改过'); await b.ask('ai.set', { install: false }); assert.equal(readFileSync(F, 'utf8'), '我改过'); assert.deepEqual(links(), [null, null]); await b.close()
  fresh(false); const c = pcs(refuse), at = BOTH[0]!, s = c.one(); s.place(); writeFileSync(path.join(at, 'SKILL.md'), '改了'); s.drop(); assert.equal(readFileSync(path.join(at, 'SKILL.md'), 'utf8'), '改了'); const e = pcs(), one = e.one(); one.place(); assert.equal(readFileSync(path.join(at, 'SKILL.md'), 'utf8'), '改了'); rmSync(at, { recursive: true }); e.one().place(); const next = e.one(); next.clear(); assert.ok(!there(at)); assert.equal(e.record(), null)
})
test('照技能里的命令真的问得到；没有监听时文件不存在，照技能说的改用 dws', async () => {
  fresh(); const b = await pc({}, {}, 'pilot', ON), cmd = (): string => readFileSync(path.join(BOTH[1]!, 'SKILL.md'), 'utf8').match(/```sh\n(.+)\n```/)![1]!.replaceAll('$HOME/.dingtalk-orca', b.root).replace('2026-01-31', '2020-01-01'), run = () => new Promise<{ code: number; out: string }>((ok) => { execFile('/bin/sh', ['-c', cmd()], (e, out, err) => ok({ code: Number(e?.code ?? 0), out: out + err })) })
  await until('放好了', () => there(BOTH[1]!)); assert.notEqual((await run()).code, 0); await b.open('dm'); b.dws.feed(say('o2o_all', '盘点表明天给您', { sender: '张三' })); await b.rows('messages', 1); const r = await until('查到', async () => { const x = await run(); return x.code === 0 && (JSON.parse(x.out) as { ok: boolean; items: { text: string }[] }) }); assert.deepEqual([r.ok, r.items.map((x) => x.text)], [true, ['盘点表明天给您']])
  // 有人连着不放，停的时候也不等他
  const { port } = new URL(readFileSync(path.join(b.root, 'ask.conf'), 'utf8').match(/url = "(.+)"/)![1]!), s = net.connect(Number(port), '127.0.0.1'), shut = new Promise((ok) => { s.on('error', () => {}).on('close', ok) }); await new Promise((ok) => { s.write('GET / HTTP/1.1\r\n', ok) }); const t0 = Date.now(); await b.stop(); await shut; assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0}ms`)
})
test('上次没收走的换成这一版：指向旧版本的、已经断掉的、0.3.1 指向设置文件夹的和复制的；旧的源文件一起清掉', () => {
  fresh(); const c = pcs(), gone = path.join(tmp(), '旧版本', SKILL), file = path.join(c.root, 'skill.json'); for (const d of BOTH) symlinkSync(gone, d); writeFileSync(file, JSON.stringify(Object.fromEntries(BOTH.map((d) => [d, gone])))); let s = c.one(); s.place(); assert.deepEqual(links(), [c.src, c.src]); assert.deepEqual(c.record(), Object.fromEntries(BOTH.map((d) => [d, c.src]))); assert.match(c.said(), /收走原来放的技能/); s.drop(); assert.equal(c.record(), null)
  const own = path.join(c.root, 'skill', SKILL); mkdirSync(own, { recursive: true }); writeFileSync(path.join(own, 'SKILL.md'), `旧的\n${MARK}\n`); symlinkSync(own, BOTH[0]!); mkdirSync(BOTH[1]!); writeFileSync(path.join(BOTH[1]!, 'SKILL.md'), `旧的\n${MARK}\n`); s = c.one(); s.place(); assert.deepEqual(links(), [c.src, c.src]); assert.ok(!existsSync(path.join(c.root, 'skill'))); assert.match(c.said(), /旧版自己写的技能源文件删掉了/); s.drop()
  symlinkSync(own, BOTH[0]!); s = c.one(); s.place(); assert.deepEqual(links(), [c.src, c.src]); s.drop(); kept(); return Promise.resolve() // 源文件夹先没了，链接断着
})
test('别人的同名技能一律不动：文件夹、链接、断掉的链接；说一次，不每次检查都说；拿走以后就放上', () => {
  for (const make of [(p: string) => { mkdirSync(p); writeFileSync(path.join(p, 'SKILL.md'), '别人写的') }, (p: string) => { symlinkSync(AG, p) }, (p: string) => { symlinkSync('/没有/这里', p) }]) {
    fresh(false); const at = BOTH[0]!, c = pcs(), s = c.one(); make(at); const look = (): string => (lstatSync(at).isSymbolicLink() ? readlinkSync(at) : readFileSync(path.join(at, 'SKILL.md'), 'utf8')), was = look(); s.place(); s.place(); assert.equal(look(), was); assert.deepEqual(s.now().taken, [at]); assert.equal(c.said().split('不是插件放的，不动它').length, 2)
    rmSync(at, { recursive: true }); s.place(); assert.deepEqual([readlinkSync(at), s.now().taken], [c.src, []]); rmSync(at); make(at); s.drop(); assert.equal(look(), was); assert.match(c.said(), /已经被换掉，不动它/)
  } return Promise.resolve()
})
test('不能链接就复制，细节文件也在；换版本跟着换；收走只删自己放的文件，别人放进来的留下', () => {
  fresh(false); const at = BOTH[0]!, c = pcs(refuse), a = c.one(); a.place(); assert.ok(!lstatSync(at).isSymbolicLink()); assert.deepEqual([readdirSync(at).sort(), readdirSync(path.join(at, 'docs')).sort()], [['.orca-dingtalk-copy.json', 'SKILL.md', 'docs'], ['letters.md', 'query.md']]); assert.match(c.said(), /链接不成，改成复制：.*code=EPERM/); assert.ok(!existsSync(path.join(HOME, '.claude'))); const n = c.said().length; a.place(); assert.equal(c.said().length, n)
  writeFileSync(path.join(c.src, 'docs/新的.md'), '新'); rmSync(path.join(c.src, 'docs/query.md')); const b = c.one(); b.place(); assert.deepEqual(readdirSync(path.join(at, 'docs')).sort(), ['letters.md', '新的.md']); a.drop(); assert.ok(existsSync(at), '旧的后停，不能拿走新的'); b.drop(); assert.ok(!there(at)); assert.equal(c.record(), null)
  const d = c.one(); d.place(); writeFileSync(path.join(at, 'docs/别人放的.md'), 'x'); d.drop(); assert.deepEqual([readdirSync(at), readdirSync(path.join(at, 'docs'))], [['docs'], ['别人放的.md']]); assert.match(c.said(), /里面有别人放的文件，文件夹留着/); kept()
  rmSync(at, { recursive: true }); rmSync(path.join(c.src, 'docs'), { recursive: true }); const e = c.one(); e.place(); writeFileSync(path.join(at, '.orca-dingtalk-copy.json'), JSON.stringify({ id: '别的', files: ['SKILL.md'] })); e.drop(); assert.ok(existsSync(path.join(at, 'SKILL.md'))); return Promise.resolve()
})
test('新版先放、旧版后停，旧版不拿走新的；停了以后不再放；两处是同一个文件夹只放一次；记录坏了、源文件没了都有声', () => {
  fresh(false); mkdirSync(path.join(HOME, '.claude')); symlinkSync(AG, CL); const at = BOTH[0]!, c = pcs(), next = path.join(tmp(), SKILL); cpSync(SRC, next, { recursive: true }); const a = c.one(), b = c.one(next); a.place(); assert.equal(c.said().split('技能放好了').length, 2); b.place(); a.drop(); assert.equal(readlinkSync(at), next); assert.deepEqual(c.record(), { [at]: next }); b.drop(); b.place(); assert.ok(!there(at))
  writeFileSync(path.join(c.root, 'skill.json'), '{坏'); const d = c.one(); d.place(); assert.equal(readlinkSync(at), c.src); assert.match(c.said(), /技能的记录读不出来/); d.drop(); const e = c.one(path.join(c.root, '没有')); e.place(); e.place(); assert.ok(!there(at)); assert.deepEqual(e.now().missing, [SKILL]); assert.equal(c.said().split('没有技能的源文件').length, 2); kept(); return Promise.resolve()
})
test('Windows 上读回来的位置：带前缀、末尾有斜杠、大小写不一样，都认得', () => {
  const p = 'C:\\Orca\\plugins\\abc\\skills\\orca-dingtalk'; for (const x of [`\\\\?\\${p}\\`, p.toLowerCase(), p + '\\', p.replaceAll('\\', '/')]) assert.ok(same(x, p, true), x); assert.ok(!same(p.replace('abc', 'abd'), p, true)); assert.ok(same('/a/b/', '/a/b', false)); assert.ok(!same('/a/B', '/a/b', false)); return Promise.resolve()
})
test('技能的内容：短，每个文件都有记号，写到的细节文件都在，不提哪台电脑', () => {
  const all = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md')); assert.deepEqual(all.sort(), ['SKILL.md', 'docs/letters.md', 'docs/query.md'].map((f) => path.normalize(f))); for (const f of all) assert.ok(readFileSync(path.join(SRC, f), 'utf8').includes(MARK), f)
  const t = readFileSync(path.join(SRC, 'SKILL.md'), 'utf8'); assert.ok(t.length < 2600, String(t.length)); for (const m of t.matchAll(/\]\((.+?)\)/g)) assert.ok(existsSync(path.join(SRC, m[1]!)), m[1]); assert.match(t, new RegExp(`^---\nname: ${SKILL}\ndescription: [^\n:]+\n---\n`)); return Promise.resolve()
})
test('技能里写的中英文开头和说法，和信里真的用的一样（技能文件不翻译，靠这张对照表认英文的信）', () => {
  const doc = readFileSync(path.join(SRC, 'docs/letters.md'), 'utf8'), skill = readFileSync(path.join(SRC, 'SKILL.md'), 'utf8'), all = Object.values(en as Record<string, string>).join('\n')
  for (const k of ['letter.head.message', 'letter.head.reminder', 'news.head']) for (const l of [zh, en] as Record<string, string>[]) { assert.ok(doc.includes(l[k]!), l[k]); assert.ok(skill.includes(l[k]!), l[k]) }
  // 对照表里英文那一列：每一句，英文的信里都真的有
  const cells = [...doc.matchAll(/^\| .+? \| (.+?) \|$/gm)].map((m) => m[1]!).filter((x) => /^[\x20-\x7e、]+$/.test(x)); assert.ok(cells.length >= 8, String(cells.length))
  for (const cell of cells) for (const p of cell.split('、')) assert.ok(all.includes(p), `英文的信里没有「${p}」`)
  return Promise.resolve()
})
test('插件原地换了版本：技能的源文件跟着变，不算被人改过，照收；清单没变只改了技能的，还是留给他', () => {
  for (const newer of [true, false]) {
    fresh(); const dir = tmp(), src = path.join(dir, 'skills', SKILL), root = tmp(), said: string[] = [], card = path.join(dir, 'orca-plugin.json'); cpSync(SRC, src, { recursive: true }); writeFileSync(card, '{"version":"1"}')
    const s = createSkill({ log: { say: (x: string) => said.push(x) } }); s.settle(path.join(root, 'skill.json'), path.join(root, 'skill'), [{ name: SKILL, src }]); assert.deepEqual(links(), [src, src]); writeFileSync(path.join(src, 'SKILL.md'), '新的一版'); if (newer) writeFileSync(card, '{"version":"2"}'); s.drop()
    if (newer) { assert.ok(BOTH.every((p) => !there(p))); assert.match(said.join('\n'), /插件换过版本了/) } else { assert.ok(BOTH.every((p) => there(p) && !lstatSync(p).isSymbolicLink())); assert.match(said.join('\n'), /技能被人改过，不收/) }
  }
  return Promise.resolve()
})
