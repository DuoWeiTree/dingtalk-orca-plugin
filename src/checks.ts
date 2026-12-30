// 检查结果怎么说。整台电脑的问题单独列，每个连接各说各的。纯判断，不联网、不读文件。
import { isConfirmed, type Binding } from './config'
import type { Verdict } from './dingtalk/credentials'
import type { Live } from './dingtalk/stream'
import type { Act } from './issues'
import type { Bots } from './orca/bots'
import type { Halt, Mode } from './events'
export type Tone = 'success' | 'warning' | 'danger'
/** 整台电脑的问题，正常时没有。blocks：不解决就不能连接。 */
export type Problem = { id: 'home' | 'keyring' | 'bots'; title: string; detail: string; how: string; tone: Tone; blocks: boolean }
/** word 是几个字的状态；detail 一句话说原因；how 说怎么办；act 是点一下能做什么。 */
export type Health = { tone: Tone; word: string; detail: string; how: string; act: Act }
export type Facts = { homeProblem: string; configProblems: string[]; configBroken: boolean; configFile: string; keyring: boolean | string; bots: Bots }

export function machineProblems(f: Facts): Problem[] {
  const out: Problem[] = [], add = (id: Problem['id'], title: string, detail: string, how: string, blocks: boolean) => { out.push({ id, title, detail, how, tone: blocks ? 'danger' : 'warning', blocks }) }
  if (f.homeProblem) add('home', '保存设置的文件夹用不了', f.homeProblem, '处理好以后，点「重试」。', true)
  else if (f.configProblems.length) add('home', '设置文件有问题', f.configProblems.join('；'), `请改好这个文件，再点「重试」：${f.configFile}`, f.configBroken)
  if (f.keyring === false) add('keyring', '系统密码库用不了，现在不能连接', '连接用的密钥要加密保存', 'Linux 请安装并解锁「GNOME 密钥环」或「KDE 钱包」，注销再登录，然后重开 Orca。Mac 和 Windows 自带，请重开 Orca 再试。', true)
  else if (f.keyring !== true) add('keyring', '没查成系统密码库能不能用', f.keyring, '点「重试」。', false)
  if (!f.bots.ok) add('bots', '没拿到 bot 列表', f.bots.why, '点「重试」。', true)
  return out
}
/** 刚连，还没有结果。只是一小会儿，不算问题。 */
export const CONNECTING = '正在连'
export function health(b: Binding, hasSecret: boolean, verdict: Verdict | null, bot: { paused: boolean } | null | undefined, live: Live | null = null): Health {
  const h = (tone: Tone, word: string, detail: string, how = '', act: Act = ''): Health => ({ tone, word, detail, how, act })
  if (bot === null) return h('danger', 'bot 没了', '这个 bot 已经被删掉，只剩下钉钉这头的连接', '不要了就点「断开」。')
  if (!b.robot || !hasSecret) return h('danger', '需重连', '这台电脑上没有它的密钥', '', 'reconnect')
  if (verdict?.kind === 'rejected') return h('danger', '需重连', '钉钉里的机器人已被删除或重置', '', 'reconnect')
  if (verdict?.kind !== 'ok' && !live) return h('warning', '没查成', verdict?.why ?? '还没核对', '', 'retry')
  if (bot?.paused) return h('warning', 'bot 暂停了', '这个 bot 在 Orca 里暂停着', '在 Orca 里恢复它。')
  if (!isConfirmed(b)) return h('warning', '要确认', '「谁可以找它」改过，还没有确认', '', 'settings')
  if (!b.owner) return h('warning', '要认主人', '还不知道谁是主人', '', 'settings')
  if (live?.state === 'connecting') return h('warning', CONNECTING, '正在和钉钉建立连接')
  if (live?.state === 'down') return h('warning', '重连中', `连接断开，正在自动重连（${live.why}）`, '', 'retry')
  if (live?.state === 'off') return h('danger', '收不到消息', live.why || '没有在收消息', '', 'retry')
  return h('success', '已连接', '收发正常')
}
/** 状态栏上的一句话，和停在上面看到的。颜色只选语气：danger 已经停了要人处理，warning 要留意，其余 neutral。 */
export type Overall = { text: string; tone: 'neutral' | 'warning' | 'danger'; tip: string }
/** 个人事件现在怎样。in：登录着钉钉；dead：该收的一种都没收着。 */
export type Personal = { /** 登录着几家时：提醒停了几家，登录过期几家。只有一家时都是 0，照原来的说。 */ stopped?: number; expired?: number; in: boolean; mode: Mode; halt: Halt | null; bot: string; failed: number; dead: boolean }
/** 想开的里面有没开成的，而且一种都没在收。 */
export const allFailed = (l: { status: string }[]): boolean => l.some((e) => e.status === 'failed') && !l.some((e) => e.status === 'on' || e.status === 'opening')
const clip = (s: string): string => { const c = [...s]; return c.length > 5 ? c.slice(0, 5).join('') + '…' : s }
/** 同时有几种情况，只报最要紧的一种；别的放在提示里。 */
export function overall(problems: Problem[], all: (Health & { bot: string })[], p: Personal): Overall {
  const bad = problems.filter((x) => x.tone === 'danger').length + all.filter((h) => h.tone === 'danger').length, rest = problems.filter((x) => x.tone !== 'danger').length + all.filter((h) => h.tone === 'warning').length
  const n = all.length, why = [...problems.map((x) => x.title), ...all.filter((h) => h.tone !== 'success').map((h) => `${h.bot}：${h.word}`)], auto = p.mode === 'auto', name = auto ? '全自动' : '副驾驶'
  const s = (tone: Overall['tone'], text: string, tip: string): Overall => ({ tone, text: `钉钉：${text}`, tip: [`钉钉：${tip}`, ...why].join('；') }), h = p.halt, gone = h?.why === 'gone' ? '已被删除' : '已暂停'
  if (h?.why === 'auth' || h?.why === 'denied') return s('danger', '全自动已暂停', `${h.why === 'auth' ? '钉钉要你先授权' : '公司的钉钉不让这样做'}，全自动已暂停，先只提醒你，请打开设置页重试`)
  if (h?.why === 'self') return s('danger', '全自动已暂停', '还没认准哪些消息是你自己发的，全自动已暂停，先只提醒你，认准了会自己恢复')
  if (h && h.why !== 'choose') return h.mode === 'auto' ? s('danger', '全自动已暂停', `「${h.name}」${gone}，全自动已暂停，请换一个 bot 或回到默认`) : s('danger', '个人事件已暂停', `「${h.name}」${gone}，个人事件已暂停，请换一个 bot 或回到默认`)
  if (auto && p.dead) return s('danger', '全自动已暂停', `有 ${p.failed} 项事件没开成，请打开设置页查看并重试`)
  if (bad) return s('danger', `${bad} 处要处理`, '点一下打开面板')
  if (p.expired) return s('danger', `${p.expired} 家登录过期`, `${p.expired} 家公司的登录过期了，别家不受影响，请打开面板重新登录`)
  if (p.stopped) return s('warning', `${p.stopped} 家提醒停了`, `${p.stopped} 家公司的提醒停了，别家不受影响，请打开面板查看`)
  if (p.failed) return s('danger', `${name}·${p.failed}项失败`, `${name}运行中，但有 ${p.failed} 项事件没开成，请打开设置页查看并重试`)
  if (h) return s('warning', '待选 bot', '个人事件已升级，原开启项已暂停，请打开面板选择一个本机 bot')
  if (auto) return s('warning', `全自动（${clip(p.bot)}）`, `全自动运行中，由「${p.bot}」代你处理消息，回来后请及时切回`)
  if (rest) return s('warning', `有 ${rest} 处要看看`, '点一下打开面板')
  const linked = n ? `，当前连着 ${n} 个机器人` : ''
  if (p.mode === 'copilot') return s('neutral', n ? `副驾驶 · 连着 ${n} 个` : '副驾驶', `副驾驶运行中（${p.bot}）${linked}`)
  if (n) return s('neutral', `连着 ${n} 个`, `${p.in ? '已登录' : '未登录'}${linked}`)
  return p.in ? s('neutral', '已登录', '已登录，个人事件为默认模式') : s('neutral', '未登录', '尚未登录钉钉账号，点击打开面板扫码登录')
}
