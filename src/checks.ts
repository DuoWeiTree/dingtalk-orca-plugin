// 检查结果怎么说。整台电脑的问题单独列，每个连接各说各的。纯判断，不联网、不读文件。
import { isConfirmed, type Binding } from './config'
import type { Verdict } from './dingtalk/credentials'
import type { Live } from './dingtalk/stream'
import type { Act } from './issues'
import type { Bots } from './orca/bots'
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
export type Overall = { text: string; tone: Tone }
/** 状态栏上的一句话。 */
export function overall(problems: Problem[], all: Health[]): Overall {
  const bad = problems.filter((p) => p.tone === 'danger').length + all.filter((h) => h.tone === 'danger').length
  if (bad) return { text: `钉钉：${bad} 处要处理`, tone: 'danger' }
  if (!all.length) return { text: '钉钉：还没连接', tone: 'warning' }
  const rest = all.filter((h) => h.tone !== 'success').length
  return rest || problems.length ? { text: `钉钉：连着 ${all.length} 个，有 ${rest + problems.length} 处要看看`, tone: 'warning' } : { text: `钉钉：连着 ${all.length} 个`, tone: 'success' }
}
