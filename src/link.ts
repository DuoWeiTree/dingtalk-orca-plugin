// 一个连接从头到尾：收钉钉消息 → 看谁能用 → 合并 → 交给 bot → 取回答 → 发回原会话。每个连接各有一份，互不相干。
// 每一步先存进这个连接自己的文件夹再往下走，所以插件重启、Orca 重开后能接着做；说不准做没做成的，不重做，只告诉对方。
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { mayGetFiles, mayTalk } from './access'
import { createBinding, type Offer } from './binding'
import type { Binding } from './config'
import { ApiError, createApi, missing, SORTS } from './dingtalk/api'
import { createMedia, type Got } from './dingtalk/media'
import { readMessage, type Attach, type Incoming } from './dingtalk/message'
import { sendReply } from './dingtalk/reply'
import { sendFile } from './dingtalk/send'
import { runStream, type Live, type Raw } from './dingtalk/stream'
import { LIMIT_MINUTES, type Options } from './fields'
import { createTurns, FALLBACK, type Ask, type TurnsState } from './filter/turns'
import { explain, type Log } from './log'
import type { Match } from './login'
import { botFolder } from './orca/bots'
import { chatGone, createDesk, isPaused } from './orca/desk'
import { bodyOf, stripClosing, subjectOf, type Part } from './orca/mail'
import { FILES_AT_ONCE, newTag, pickFile, takeFiles } from './outbox'
import { writePrivate } from './store/files'
import { createHistory, type Quote } from './store/history'

/** 收下的一条消息里，交给 bot 时要用的部分。 */
type Kept = { name: string; staffId: string; group: boolean; groupName: string; text: string; attach: Attach[]; robotCode: string; quote: Quote | null; quoteAttach: Attach | null }
/** 要交给 bot 的一件事。queued 还没交；sending 正在交（停在这一步说不准交到没有）；waiting 等回答；answered 答过了，再等等看有没有补充。 */
type Job = { ask: Ask; step: 'queued' | 'sending' | 'waiting' | 'answered'; requestId: string; at: number; replying: number }
export type Stranger = { staffId: string; name: string; at: number }
type Saved = { turns: TurnsState; inbox: [string, Kept][]; jobs: Job[]; chats: [string, string][]; took: string[]; desk: string; lastAt: number; downs: { from: number; to: number }[]; strangers: Stranger[]; fileTag: string; robotCode: string }
/** 给面板看的情况。trouble 是最近一次没做成的事。 */
export type LinkStatus = { live: Live; lastAt: number; downs: { from: number; to: number }[]; downSince: number; waiting: number; waitingSince: number; trouble: { text: string; at: number } | null; code: { code: string; until: number } | null; strangers: Stranger[]; /** 钉钉说的「机器人 ID」，收到过消息才知道。 */ robotCode: string }
type Hooks = Record<string, { webhook: string; expires: number }>
export type LinkOptions = {
  binding: Binding; clientSecret: string; dir: string; options: Options; botName: string; log: Log
  /** 临时回复地址放机密存储，不写文件。 */
  hooks: { read(): Promise<string | null>; keep(v: string): Promise<void> }
  onChange(): void
  /** 认出了主人，或者第一次知道主人叫什么。null 是原来记的不是主人。was 是原来记的人员编号，没有就是空的。 */
  onOwner(owner: Binding['owner'], was: string): void
  /** 主人还没核对过时问：这个人是不是登录着这台电脑钉钉的人。 */
  whois(corpId: string, staffId: string, careful: boolean): Promise<Match>
  /** 交信时 Orca 说这个 bot 暂停了。 */
  onPaused(): void
  /** 主人的名字还是占位的那个。 */
  unnamed(name: string): boolean
  /** 要往钉钉说这句话了。主人在收本人的事件时，好认出这是本机机器人说的。 */
  saying(text: string): void
  /** Orca 刚打开时，标签页可能还没恢复好：这么久以内不急着说它不在了。测试里改短。 */
  settleMs?: number
}
const DAY = 86400000, MINUTE = 60000, OUTSIDE_EVERY = 10 * MINUTE
const SORRY = '抱歉，刚才那句没处理成，请再发一次。', UNSURE = '刚才那句可能没处理成。过几分钟还没有回答的话，请再发一次。', PAUSED = '我现在暂停着，这句没有处理。暂停期间发来的都不会处理，等我恢复了请再发一次。', HALF = '刚才的回答可能没发全。没看到的话，请再问一次。', TOO_MANY = '消息有点多，先歇一会儿。这一句没有处理，请过几分钟再发。'
/** 还没有主人时，私聊来的多半就是主人本人，说「不在服务范围内」会让人以为坏了。「要认主人」是面板上那一行写的字。 */
const WHOSE = '我还没认出主人。您是主人的话，请到电脑上 Orca 的钉钉面板里，照「要认主人」的提示做一次。'
/** 消息编号很长，日志里只写尾巴。 */
const tail = (id: string): string => `消息 …${id.slice(-6)}`
const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
export type Link = ReturnType<typeof createLink>

export function createLink(o: LinkOptions) {
  const SETTLE = o.settleMs ?? 30000
  let b = o.binding, options = o.options, botName = o.botName, halted = false, dead = false, desk = '', lastAt = 0, downSince = 0, pollTimer: NodeJS.Timeout | undefined, turnTimer: NodeJS.Timeout | undefined, lastLook = 0, inboxFails = 0, fileTag = newTag(), robotCode = '', skip: (() => void) | null = null, fileTrouble = false
  const log: Log = { ...o.log, say: (s) => o.log.say(`「${botName}」${s}`) }, file = path.join(o.dir, 'state.json'), startedAt = Date.now(), halt = new AbortController()
  mkdirSync(o.dir, { recursive: true, mode: 0o700 })
  let live: Live = { state: 'connecting', why: '', since: startedAt }, trouble: LinkStatus['trouble'] = null, code: LinkStatus['code'] = null, hooks: Hooks = {}, jobs: Job[] = [], downs: Saved['downs'] = [], strangers: Stranger[] = []
  const inbox = new Map<string, Kept>(), chats = new Map<string, string>(), took = new Set<string>(), binder = createBinding(), gave = new Map<string, number[]>(), told = new Map<string, number>()
  const history = createHistory(path.join(o.dir, 'messages.jsonl'), () => options.keepDays, log)
  const api = createApi({ apiBase: options.apiBase, clientId: b.robot!.clientId, clientSecret: o.clientSecret, log })
  const media = createMedia({ api, clientId: b.robot!.clientId, dir: path.join(o.dir, 'files'), maxBytes: () => options.maxFileMB * 1048576, log })
  const names = (): string[] => [b.robot?.name, botName].filter((x): x is string => !!x)
  const turns = createTurns({ quietMs: options.quietSeconds * 1000, holdMs: options.holdSeconds * 1000, names: names() }, (s) => log.say(s), (m, why) => log.say(`不处理一条消息：${why}（${m.senderName}，${m.text.length} 字）`))
  const orca = createDesk({ log, cli: () => options.orcaCli, bot: () => ({ id: b.bot!.id, name: botName }) })
  const wrong = (text: string): void => { log.say(`没做成：${text}`); trouble = { text: log.mask(text).slice(0, 200), at: Date.now() }; fileTrouble = false; o.onChange() }
  /** 后来又做成了，上次没做成的就算过去了。文件的事要等文件发成才算。 */
  const well = (sentFile: boolean): void => { if (trouble && (sentFile || !fileTrouble)) trouble = null }

  function save(): void {
    if (dead) return
    const need = new Set([...turns.ids(), ...jobs.flatMap((j) => j.ask.open)]); for (const id of inbox.keys()) if (!need.has(id)) { inbox.delete(id); files.delete(id) }
    const s: Saved = { turns: turns.save(), inbox: [...inbox], jobs, chats: [...chats].slice(-500), took: [...took].slice(-500), desk, lastAt, downs, strangers, fileTag, robotCode }
    try { writePrivate(file, JSON.stringify(s)) } catch (e) { wrong(`进度存不下来，插件重启后可能接不上：${explain(e)}`) }
  }
  function load(): void {
    if (!existsSync(file)) return
    try {
      const s = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>
      turns.load(s.turns ?? {}); for (const [k, v] of s.inbox ?? []) inbox.set(k, v); for (const [k, v] of s.chats ?? []) chats.set(k, v); for (const x of s.took ?? []) took.add(x)
      jobs = s.jobs ?? []; desk = s.desk ?? ''; lastAt = s.lastAt ?? 0; downs = s.downs ?? []; strangers = s.strangers ?? []; fileTag = s.fileTag ?? fileTag; robotCode = s.robotCode ?? ''; log.hideId(robotCode)
    } catch (e) { log.say(`上次的进度读不出来，从头开始：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) } // 语法错误的原文会带出消息内容，不照抄
  }

  // ---------- 回复地址 ----------
  let hookLine: Promise<unknown> = Promise.resolve()
  function keepHook(conv: string, webhook: string, expires: number): void {
    if (!webhook) return
    const { [conv]: _old, ...rest } = hooks; hooks = Object.fromEntries([...Object.entries(rest).filter(([, h]) => !h.expires || h.expires > Date.now()).slice(-29), [conv, { webhook, expires }]])
    hookLine = hookLine.then(() => (dead ? undefined : o.hooks.keep(JSON.stringify(hooks)))).catch((e: unknown) => log.say(`回复地址没存进机密存储，插件重启后这几句会回不了：${explain(e)}`))
  }
  // ---------- 排队：同一个会话里按先后来，不同会话互不等 ----------
  const lanes = new Map<string, Promise<void>>()
  function lane(key: string, job: () => Promise<void>): void {
    const p = (lanes.get(key) ?? Promise.resolve()).then(job).catch((e: unknown) => { log.say(`${(e as Error).stack ?? ''}`); wrong(`处理消息时出错：${explain(e)}`) }).finally(() => { if (lanes.get(key) === p) lanes.delete(key) }); lanes.set(key, p)
  }
  type To = { conv: string; group: boolean; staffId: string }
  /** 发回钉钉。没发成就记下来，绝不悄悄丢掉。 */
  async function reply(to: To, text: string, what = '回答', no = ''): Promise<boolean> {
    const h = hooks[to.conv], t0 = Date.now()
    if (!h) { wrong(`${what}没发回钉钉：没有回复地址（插件重启过，或钉钉没给）`); return false }
    o.saying(text); const s = await sendReply({ ...h, atStaffId: to.group ? to.staffId : '' }, text, options.apiBase, log, (part, sent) => history.add({ dir: 'out', conv: to.conv, text: part, at: sent.at, start: sent.start, ...(sent.key && { key: sent.key }), ...(sent.id && { id: sent.id }) }))
    if (!s.ok) { if (no) log.say(`${no}没发成`); wrong(`${what}没发回钉钉：${s.why}${s.unsure ? '。对方可能其实收到了，所以没有重发' : ''}`); return false }
    log.say(`${no}${what}发回钉钉了：${text.length} 字，${Date.now() - t0}ms`); return true
  }
  /** 把 bot 要发的文件逐个检查、上传、发出去。返回没发成的，一句一个，要照实告诉对方。 */
  async function deliver(j: Job, to: To, asked: string[]): Promise<string[]> {
    const a = no(j.ask), k = inbox.get(j.ask.open.at(-1) ?? ''), who = `${j.ask.senderName}（${mayTalk(b, to.staffId).isOwner ? '主人' : mayGetFiles(b, to.staffId) ? '名单里的人' : '不能收文件的人'}）`, where = to.group ? '群里' : '单聊', bad: string[] = []
    /** 钉钉或 Orca 那头出的错，面板上也要说；bot 要发不该发的，记日志、告诉对方就够了。 */
    const miss = (file: string, name: string, why: string, detail: string): void => { log.say(`${a}文件没发成：${who}要的，${file}，${where}，${detail}`); bad.push(`「${name}」没发成：${why}。`) }
    if (!mayGetFiles(b, to.staffId)) { for (const f of asked) miss(f, path.basename(f), '您现在只能收到文字，要文件请找主人', '按设置不发给这个人'); return bad }
    const home = await botFolder(options.orcaCli, { id: b.bot!.id, name: botName }, log)
    if (!home.ok) { for (const f of asked) miss(f, path.basename(f), '这会儿查不到文件在哪', home.why); wrong(`文件没发成：查不到 bot 自己的文件夹（${home.why}）`); fileTrouble = true; return bad }
    for (const [i, f] of asked.entries()) {
      const t0 = Date.now(); if (i >= FILES_AT_ONCE) { miss(f, path.basename(f), `一次最多发 ${FILES_AT_ONCE} 个`, '超过一次能发的个数'); continue }
      let size = '', rel = f, name = path.basename(f)
      try {
        const p = await pickFile(home.dir, f); rel = p.rel || f; name = p.name; if (!p.ok) { miss(rel, name, p.why, `没有交给钉钉：${p.why}`); continue }
        size = `${p.data.length} 字节`; const key = await sendFile({ api, uploadBase: options.scanBase, clientId: b.robot!.clientId, log }, { ...to, robotCode: k?.robotCode ?? '' }, p)
        history.add({ dir: 'out', conv: to.conv, text: `[${p.image ? '图片' : '文件'}：${name}]`, at: Date.now(), start: t0, ...(key && { key }), files: [{ label: `文件「${name}」`, file: path.join(home.dir, rel) }] })
        log.say(`${a}文件发成了：${who}要的，${rel}，${size}，发到${where}，${Date.now() - t0}ms`)
      } catch (e) {
        const x = e instanceof ApiError ? e : new ApiError('', '插件自己出错了', {}, e), sort = x.more.sort ?? 'other', need = missing(x.more.said ?? '')
        miss(rel, name, sort === 'norights' ? '这个机器人还没有发文件的权限，要请主人处理' : sort === 'unsure' ? `没收到钉钉的回执（${x.short}）。您可能其实收到了，所以没有重发` : x.short.replace(/[。.]$/, ''), `${size && size + '，'}${Date.now() - t0}ms，原因分类：${SORTS[sort]}，错误码 ${x.more.code ?? '没有'}，钉钉说：${x.more.said || x.short}；${explain(e)}`)
        wrong(sort === 'norights' ? `文件没发成：没有权限。请到钉钉开发者后台，打开这个机器人的应用，在「权限管理」里开通${need ? `「${need}」` : '发送机器人消息的权限'}。错误码 ${x.more.code ?? '没有'}` : `文件没发成（${SORTS[sort]}）：${x.short}${x.more.code ? `，错误码 ${x.more.code}` : ''}`); fileTrouble = true
      }
    }
    return bad
  }
  const say = (to: To, text: string, what: string): void => lane(`out:${to.conv}`, async () => { await reply(to, text, what) })

  // ---------- 收 ----------
  function onMessage(d: Raw): void {
    const m = readMessage(d); if (typeof m === 'string') { log.say(`收到一条认不出的消息：${m}，类型 ${String(d.msgtype)}`); return }
    log.hideId(m.sender.staffId); log.hideId(m.sender.key); lastAt = Date.now(); if (m.robotCode && m.robotCode !== robotCode) { robotCode = m.robotCode; log.hideId(robotCode); save() }
    const entry = mayTalk(b, m.sender.staffId), to: To = { conv: m.conversationId, group: m.isGroup, staffId: m.sender.staffId }
    log.say(`收到${tail(m.id)}，${m.isGroup ? '群里' : '单聊'}消息：${m.sender.name}（${!b.owner ? '还没认出主人' : entry.isOwner ? '主人' : entry.allowed ? '允许的人' : '不在范围内'}），类型 ${String(d.msgtype)}，${m.text.length} 字，附件 ${m.attach.length}，${m.quote ? '有引用，' : ''}路上 ${Date.now() - m.at}ms`)
    if (turns.seen(m.id)) { log.say(`${tail(m.id)}收过了，不再处理`); return }
    const ask = !m.isGroup && !b.owner?.sure
    if (b.owner && !asking && !ask) { take(m, to); return }
    if (!b.owner && isCode(m, to)) return
    asking++; asked = asked.then(async () => { if (ask && !b.owner?.sure) await recognize(m) }).catch((e: unknown) => { log.say(`认主人时出错：${explain(e)}`) }).then(() => { asking--; if (halted) log.say(`${tail(m.id)}还没处理就停下了`); else take(m, to) }) // 查的时候又来的话排在后面，次序不乱
  }
  let asking = 0, asked: Promise<void> = Promise.resolve()
  let vague = ''
  /** 主人还没核对过：拿私聊的人和这台电脑的钉钉登录对。对上了就是主人，以后不再对；原来记的主人是同一家公司的别人，就不再当主人；分不出的，原来怎样还怎样。 */
  async function recognize(m: Incoming): Promise<void> {
    log.hideId(m.sender.corpId); const was = b.owner?.staffId ?? '', known = !!was && was === m.sender.staffId, r = await o.whois(m.sender.corpId, m.sender.staffId, known); if (halted || b.owner?.sure || (b.owner?.staffId ?? '') !== was) return
    if (r.is === 'me') {
      binder.cancel(); code = null; b = { ...b, owner: { staffId: m.sender.staffId, name: m.sender.name || '没有名字', boundAt: new Date().toISOString(), sure: true } }; log.say(`${r.why}，${known ? '原来记的主人没错' : was ? '认出主人，换掉原来记的那个人' : '认出主人'}`); o.onOwner(b.owner, was)
    } else if (known && r.is === 'other') { b = { ...b, owner: null }; log.say(`原来记的主人不是用这台电脑的人（${r.why}），不再当主人，按同事对待`); o.onOwner(null, was) }
    else if (!was) log.say(`${r.why}，不当主人`)
    else if (known && vague !== r.why) { vague = r.why; log.say(`原来记的主人，这次核对不了（${r.why}），先照旧`) }
  }
  function take(m: Incoming, to: To): void {
    const entry = mayTalk(b, m.sender.staffId); if (!entry.allowed) { outsider(m, to, entry.reply); return }
    if (entry.isOwner && o.unnamed(b.owner!.name) && m.sender.name) { b = { ...b, owner: { ...b.owner!, name: m.sender.name } }; o.onOwner(b.owner, b.owner!.staffId) }
    if (!entry.isOwner && !b.access.list.some((p) => p.staffId === m.sender.staffId)) visitor(m) // 范围是「所有人」时，也能从这里把人加进名单
    keepHook(m.conversationId, m.webhook, m.expires)
    const quote = m.quote && history.find(m.quote, m.conversationId); if (quote) log.say(`引用的原文${quote.found ? '找到了' : '没找到'}：${quote.how}`)
    if (!m.isGroup || m.mentionsMe) history.add({ dir: 'in', id: m.id, conv: m.conversationId, at: m.at, who: m.sender.name, text: m.text })
    inbox.set(m.id, { name: m.sender.name, staffId: m.sender.staffId, group: m.isGroup, groupName: m.groupName, text: m.text, attach: m.attach, robotCode: m.robotCode, quote, quoteAttach: quote && !quote.files.length ? m.quote!.attach ?? null : null })
    give(turns.push({ id: m.id, conversationId: m.conversationId, isGroup: m.isGroup, mentionsMe: m.mentionsMe, text: m.text, hasMedia: m.hasMedia, senderKey: m.sender.key, senderName: m.sender.name, quoted: !!m.quote }, Date.now()))
    if (inbox.has(m.id)) void fetched(m.id) // 先下载着，交的时候就不用等
    o.onChange()
  }
  function isCode(m: Incoming, to: To): boolean {
    const r: Offer = binder.offer({ text: m.text, isGroup: m.isGroup, staffId: m.sender.staffId, name: m.sender.name })
    if (r.kind === 'ignored' && !/^\s*绑定/.test(m.text)) return false
    keepHook(m.conversationId, m.webhook, m.expires)
    if (r.kind === 'ignored') { log.say(`认主人的口令没对上：${r.why}`); if (!m.isGroup) say(to, `没有认成：${r.why}。`, '认主人的结果'); return true }
    code = null; b = { ...b, owner: r.owner }; log.say('口令对上了，认出主人'); o.onOwner(r.owner, ''); say(to, '认出来了，您是主人。现在可以直接找我了。', '认主人的结果'); return true
  }
  /** 记下来找过它、还不在名单里的人，面板上好加进名单。只记是谁，不记说了什么。 */
  function visitor(m: Incoming): void { if (m.sender.staffId) strangers = [{ staffId: m.sender.staffId, name: m.sender.name, at: Date.now() }, ...strangers.filter((x) => x.staffId !== m.sender.staffId)].slice(0, 20) }
  /** 范围外的人：不交给 bot，不下载附件，不存他说的话。同一个人十分钟最多回一次。还没有主人时，私聊的换一句话；设了不回的，照样不回。 */
  function outsider(m: Incoming, to: To, text: string | null): void {
    if (m.isGroup && !m.mentionsMe) return
    if (m.sender.staffId) { visitor(m); save(); o.onChange() }
    const lost = !b.owner && !m.isGroup, what = lost ? '还没认出主人' : '不在范围内', key = JSON.stringify([m.conversationId, m.sender.key, lost]), last = told.get(key) ?? 0
    if (text === null) { log.say(`${what}，照设置不回`); return }
    if (Date.now() - last < OUTSIDE_EVERY) { log.say(lost ? `${what}，没回，刚回过（十分钟内只回一次）` : `${what}，十分钟内回过了，不再回`); return }
    for (const [k, t] of told) if (Date.now() - t > OUTSIDE_EVERY) told.delete(k)
    told.set(key, Date.now()); keepHook(m.conversationId, m.webhook, m.expires); say(to, lost ? WHOSE : text, `「${what}」`)
  }
  // ---------- 附件 ----------
  const files = new Map<string, Promise<Part>>()
  function fetched(id: string): Promise<Part> {
    const k = inbox.get(id); if (!k) return Promise.resolve({ text: '（原话已经不在本机）', quotes: [], files: [] })
    const had = files.get(id); if (had) return had
    const p = (async (): Promise<Part> => {
      const get = (a: Attach): Promise<Got> => media.get(a, k.robotCode, id), [mine, quoted] = await Promise.all([Promise.all(k.attach.map(get)), k.quoteAttach ? get(k.quoteAttach) : null])
      if (mine.length) history.addFiles(id, mine)
      return { text: k.text, files: mine, quotes: k.quote ? [{ ...k.quote, files: quoted ? [quoted] : k.quote.files }] : [] }
    })()
    files.set(id, p); return p
  }

  // ---------- 交给 bot ----------
  /** 日志里用同一个「第几件」把交出、回答、发回串起来，再往前靠消息尾号对上。 */
  const no = (a: Ask): string => `第 ${a.seq} 件：`
  const toOf = (a: Ask): To => { const k = inbox.get(a.open.at(-1) ?? ''); return { conv: a.conversationId, group: a.isGroup, staffId: k?.staffId ?? '' } }
  const brief = (a: Ask): string => { const s = [...a.open.map((id) => inbox.get(id)?.text ?? '').join(' ').replace(/\s+/g, ' ').trim()]; return s.length > 30 ? s.slice(0, 29).join('') + '…' : s.join('') || '上一句' }
  const drop = (j: Job): void => { jobs = jobs.filter((x) => x !== j) }
  function give(asks: Ask[]): void {
    for (const ask of asks) {
      log.say(no(ask) + (ask.type === 'nomore' ? `等了 ${options.holdSeconds} 秒没有下文，提醒 bot 按现有的话回答` : `${ask.reason}，${ask.ids.length} 条合成一件事，等了 ${(ask.waitedMs / 1000).toFixed(1)} 秒（${ask.ids.map(tail).join('、')}）`))
      const now = Date.now(), recent = (gave.get(ask.conversationId) ?? []).filter((t) => now - t < LIMIT_MINUTES * MINUTE), to = toOf(ask)
      if (recent.length >= options.askLimit) {
        log.say(`${no(ask)}这个会话 ${LIMIT_MINUTES} 分钟里已经交了 ${recent.length} 次，到上限了，这次不交`)
        const key = `limit:${ask.conversationId}`; if (ask.type === 'nomore') say(to, FALLBACK, '固定的一句'); else if (now - (told.get(key) ?? 0) > MINUTE) { told.set(key, now); say(to, TOO_MANY, '「请等一会儿」') }
        continue
      }
      gave.set(ask.conversationId, [...recent, now]); const j: Job = { ask, step: 'queued', requestId: '', at: now, replying: 0 }; jobs.push(j); lane(`in:${ask.conversationId}`, () => handed(j))
    }
    save(); arm()
  }
  function arm(): void {
    clearTimeout(turnTimer); const next = turns.nextAt(); if (next === null || halted) return
    turnTimer = setTimeout(() => { try { give(turns.tick(Date.now())) } catch (e) { wrong(`合并消息时出错：${explain(e)}`); clearTimeout(turnTimer); turnTimer = setTimeout(arm, 5000) } }, Math.max(20, next - Date.now()))
  }
  let opening: Promise<{ ok: true; value: string } | { ok: false; why: string }> | null = null
  /** 拿到能用的收发台，没有就开一个。 */
  const ready = (): NonNullable<typeof opening> => (opening ??= (async () => {
    if (desk) {
      let on = await orca.alive(desk)
      while (on === false && Date.now() - startedAt < SETTLE && !halted) { await wait(3000); on = await orca.alive(desk) } // Orca 刚打开时，标签页可能还没恢复好
      if (on !== false) return { ok: true as const, value: desk }
      lost()
    }
    const r = await orca.open(); if (!r.ok) return { ok: false as const, why: `Orca 里的「钉钉」标签页开不出来（${r.why}）` }
    desk = r.value; save(); return { ok: true as const, value: desk }
  })().finally(() => { opening = null }))
  /** 收发台被关了：正在等的那些，回答再也收不到，照实告诉对方。 */
  function lost(): void {
    const stuck = jobs.filter((j) => j.step === 'waiting'); log.say(`收发台不在了，可能被关掉了。${stuck.length} 件正在等回答的收不到了`)
    desk = ''; jobs = jobs.filter((j) => j.step === 'queued' || j.step === 'sending'); for (const j of stuck) say(toOf(j.ask), SORRY, '「请再发一次」')
    if (stuck.length) wrong('Orca 里的「钉钉」标签页被关了，正在等的回答收不到，已经请对方再发一次'); save()
  }
  async function hand(j: Job): Promise<void> {
    if (halted || !jobs.includes(j)) return // 停下了：还没交，下次启动接着交
    const a = j.ask, conv = a.conversationId, first = inbox.get(a.open.at(-1) ?? ''), to = toOf(a), parts = await Promise.all(a.open.map(fetched))
    const fail = (why: string, sure: boolean): void => { drop(j); log.say(`${no(a)}没交成`); wrong(`没能交给 bot：${why}${sure ? '' : '。不确定它收到没有，所以没有重交'}`); say(to, sure ? SORRY : UNSURE, '「没处理成」'); save() }
    const letter = { name: a.senderName, staffId: to.staffId, isOwner: mayTalk(b, to.staffId).isOwner, group: a.isGroup, groupName: first?.groupName ?? '', parts, text: a.text, follow: a.follow, reminder: a.type === 'nomore', holdSeconds: options.holdSeconds, fileTag: mayGetFiles(b, to.staffId) ? fileTag : '' }
    if (!mayTalk(b, to.staffId).allowed) { drop(j); log.say(no(a) + '交之前设置改了，这个人不在范围内了，不交'); save(); return }
    let at = await ready(); if (halted) return
    if (!at.ok) { fail(at.why, true); return }
    j.step = 'sending'; save()
    const subject = subjectOf(letter), body = bodyOf(letter), t0 = Date.now(); let chat = chats.get(conv) ?? '', r = await orca.send(at.value, chat, subject, body)
    if (!r.ok && chat && chatGone(r)) { log.say(no(a) + '原来的 Orca 聊天已经关了，换一个新聊天再交'); chat = ''; r = await orca.send(at.value, '', subject, body) }
    if (!r.ok && isPaused(r)) { // Orca 直接退回，确定没交到。同一个会话十分钟只说一次
      drop(j); wrong('bot 暂停了，来的消息没有交给它，已经请对方等恢复了再发'); const key = `paused:${conv}`; if (Date.now() - (told.get(key) ?? 0) > OUTSIDE_EVERY) { told.set(key, Date.now()); say(to, PAUSED, '「暂停着」') } else log.say(`${no(a)}十分钟内说过「暂停着」了，不再说`)
      save(); o.onPaused(); return
    }
    if (!r.ok) { fail(r.why, r.none); return }
    if (r.value.chat) chats.set(conv, r.value.chat)
    j.step = 'waiting'; j.requestId = r.value.requestId; j.at = Date.now(); save(); log.say(`${no(a)}交给 bot 了，信号 ${j.requestId}，${chat ? '接着原来的聊天' : '新开一个聊天'}，${Date.now() - t0}ms，等它回答`); o.onChange(); plan(1000)
  }

  /** 交的时候插件自己出了错：不能让它一直占着，也不能没有下文。 */
  async function handed(j: Job): Promise<void> {
    try { await hand(j) } catch (e) { if (jobs.includes(j) && j.step !== 'waiting') { drop(j); say(toOf(j.ask), j.step === 'queued' ? SORRY : UNSURE, '「没处理成」'); save() } throw e }
  }

  // ---------- 取回答 ----------
  /** 刚交出去问得勤，时间长了就慢慢问。 */
  function gap(): number {
    const now = Date.now(); return Math.min(...jobs.map((j) => { const age = now - j.at; return j.step === 'waiting' ? (age < 3 * MINUTE ? 2000 : age < 30 * MINUTE ? 5000 : 30000) : j.step === 'answered' ? (age < 10 * MINUTE ? 5000 : 30000) : Infinity }))
  }
  function plan(ms = gap()): void { clearTimeout(pollTimer); if (!halted && Number.isFinite(ms)) pollTimer = setTimeout(() => { void poll().catch((e: unknown) => wrong(`取回答时出错：${explain(e)}`)).finally(() => plan()) }, ms) }
  async function poll(): Promise<void> {
    if (!desk || !jobs.some((j) => j.requestId)) return
    const mine = desk, r = await orca.answers(mine); if (halted || mine !== desk) return
    if (r.ok) { if (inboxFails) { log.say(`取回答恢复了，之前连着 ${inboxFails} 次没取成`); inboxFails = 0 } for (const a of r.value) if (!took.has(a.id)) answered(a) }
    else if (++inboxFails === 5) wrong(`连着 5 次没取到 bot 的回答，还在继续试：${r.why}`)
    if (Date.now() - lastLook > SETTLE && Date.now() - startedAt > SETTLE) { lastLook = Date.now(); if (await orca.alive(mine) === false && mine === desk) lost() }
    const now = Date.now()
    for (const j of [...jobs]) {
      if (j.step === 'answered' && !j.replying && now - j.at > 60 * MINUTE) { drop(j); save() }
      else if (j.step === 'waiting' && now - j.at > DAY) { drop(j); wrong('有一句等了一天，bot 也没回答，不等了'); save() }
    }
  }
  function answered(a: { id: string; requestId: string; body: string; chat: string }): void {
    const j = jobs.find((x) => x.requestId === a.requestId); if (!j) return
    took.add(a.id); if (a.chat) chats.set(j.ask.conversationId, a.chat)
    const again = j.step === 'answered', s = stripClosing(a.body), v = turns.answer(j.ask, s.text, Date.now()), took1 = `等了 ${Math.round((Date.now() - j.at) / 1000)} 秒${again ? '，是补充的回答' : ''}`
    if (s.stripped) log.say('回答里夹着给主人检查用的格式，已去掉')
    j.step = 'answered'; j.at = Date.now(); arm()
    if (v.send === null) { log.say(`${no(j.ask)}bot 没有正式回答（${took1}）：${v.why}`); save(); o.onChange(); return }
    const got = takeFiles(v.send, fileTag), to = toOf(j.ask); log.say(`${no(j.ask)}bot 回答了（${took1}），${got.text.length} 字${got.files.length ? `，要发 ${got.files.length} 个文件` : ''}`); if (got.odd) log.say(`${no(j.ask)}回答里有像发文件的记号，但编号不对或没有单独一行，当普通文字发`)
    const late = got.text && turns.newer(j.ask) ? `回复您说的「${brief(j.ask)}」：\n\n` : ''; if (late) log.say(`${no(j.ask)}对方又说了别的，回答前面标明是回哪一句`)
    j.replying++; save(); lane(`out:${to.conv}`, async () => { try { const sent = !got.text || await reply(to, late + got.text, '回答', no(j.ask)), bad = got.files.length ? await deliver(j, to, got.files) : []; if (sent && !bad.length) well(!!got.files.length); if (bad.length) await reply(to, bad.join('\n'), '「文件没发成」', no(j.ask)) } finally { j.replying--; save(); o.onChange() } })
  }

  // ---------- 起、停 ----------
  function onStatus(s: Live): void {
    if (s.state === 'on') { if (downSince) { downs = [...downs, { from: downSince, to: s.since }].filter((x) => x.to > Date.now() - DAY).slice(-200); downSince = 0; save() } }
    else if (!halted && (s.state === 'down' || s.state === 'off')) downSince ||= s.since
    live = s; o.onChange()
  }
  function resume(): void {
    for (const j of [...jobs]) {
      if (j.replying) { j.replying = 0; wrong('上次停下时，有一句回答正在往钉钉发。不确定对方收到没有，所以没有重发，已经告诉对方'); say(toOf(j.ask), HALF, '「可能没发全」') }
      if (j.step === 'queued') { log.say(`${no(j.ask)}上次还没交，接着交`); lane(`in:${j.ask.conversationId}`, () => handed(j)) }
      if (j.step === 'sending') { drop(j); wrong('上次停下时，有一句正在交给 bot。不确定交到没有，所以没有重交'); say(toOf(j.ask), UNSURE, '「没处理成」') }
    }
    if (jobs.some((j) => j.step === 'waiting')) log.say('上次有问题还在等 bot 回答，接着等')
    save(); arm(); plan(1000)
  }
  const tidy = (): void => { try { history.trim(); media.clean(options.keepDays) } catch (e) { log.say(`清理旧消息和附件时出错：${explain(e)}`) } }, tidyTimer = setInterval(tidy, DAY / 4)
  load(); log.say('开始收发')
  const running = (async () => {
    try { hooks = JSON.parse(await o.hooks.read() || '{}') as Hooks } catch (e) { log.say(`上次的回复地址读不出来：${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`) }
    if (halted) return
    tidy(); resume()
    /** 收消息的程序正常情况下不会自己停。万一出错停了，等一会儿再开，不能就这么算了。 */
    for (let n = 0; !halted; n++) {
      try { await runStream({ apiBase: options.apiBase, clientId: b.robot!.clientId, clientSecret: o.clientSecret, signal: halt.signal, log, onMessage, onStatus, onPause: (f) => { skip = f } }) }
      catch (e) { log.say((e as Error).stack ?? ''); const s = Math.min(300, 10 * 2 ** n); wrong(`收消息的程序出错停了，${s} 秒后再开：${explain(e)}`); onStatus({ state: 'off', why: '插件自己出错了，会自动再试', since: Date.now() }); await new Promise<void>((r) => { const t = setTimeout(r, s * 1000); halt.signal.addEventListener('abort', () => { clearTimeout(t); r() }) }) }
    }
  })().catch((e: unknown) => { wrong(`收消息的程序停了：${explain(e)}`); live = { state: 'off', why: '插件自己出错了，请看日志', since: Date.now() }; o.onChange() })
  return {
    status: (): LinkStatus => { const w = jobs.filter((j) => j.step !== 'answered'); return { live, lastAt, downs: downs.filter((x) => x.to > Date.now() - DAY), downSince, waiting: w.length, waitingSince: w.length ? Math.min(...w.map((j) => j.at)) : 0, trouble, code: code && code.until > Date.now() ? code : null, strangers, robotCode } },
    /** 断着的话，不等了，马上再连。 */
    retry(): void { if (skip) { log.say('有人点了重试，马上再连'); skip() } },
    /** 改了范围、设置或 bot 的名字：不用断开，下一条就按新的来。 */
    update(x: { binding: Binding; options: Options; botName: string }): void { b = x.binding; options = x.options; botName = x.botName; turns.tune({ quietMs: options.quietSeconds * 1000, holdMs: options.holdSeconds * 1000, names: names() }); arm() },
    /** 给一个认主人用的一次性口令。 */
    ask(): { code: string; until: number } { code = binder.start(); o.onChange(); return code },
    /** 停下。手上正在交、正在发的，给一点时间做完。 */
    async stop(ms = 8000): Promise<void> {
      halted = true; halt.abort(); clearTimeout(pollTimer); clearTimeout(turnTimer); clearInterval(tidyTimer)
      await Promise.race([Promise.all([...lanes.values(), running, hookLine]), wait(ms)]); save(); dead = true; log.say('停止收发')
    }
  }
}
/** 断开以后收拾：关掉 Orca 里的标签页，删掉消息记录和附件。要先停下再调。 */
export async function clearLeftovers(dir: string, cli: string, log: Log): Promise<void> {
  const file = path.join(dir, 'state.json'); if (!existsSync(dir)) return
  let desk = ''; try { if (existsSync(file)) desk = (JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>).desk ?? '' } catch (e) { log.say(`进度文件读不出来，Orca 里的「钉钉」标签页要手动关：${(e as Error).name}`) }
  if (desk) await createDesk({ log, cli: () => cli, bot: () => ({ id: '', name: '' }) }).close(desk)
  rmSync(dir, { recursive: true, force: true }); log.say('删掉了一个连接的消息记录和附件')
}
