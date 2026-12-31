// 统一目录：插件要保存的东西都放这里，不放插件目录。
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { forLog, told } from './text'

/** 用户文件夹。全插件只从这里取。Windows 上不看 HOME：Orca 和 dws 都不看，有人设过的话两边会对不上。别的系统先看 HOME。 */
export const userHome = (win = process.platform === 'win32', env: NodeJS.ProcessEnv = process.env, system = homedir): string => (!win && env.HOME) || system()
/** 让别的程序把 dir 当成用户文件夹。 */
export const homeEnv = (dir: string): Record<string, string> => ({ HOME: dir, USERPROFILE: dir })
export const HOME_ENV = 'DINGTALK_ORCA_HOME'
export type Home = { root: string; config: string; data: string; logs: string; /** 上次启动的记录，用来说清为什么重启。 */ run: string; /** 最近的问题。 */ issues: string; /** 整台电脑的个人事件是哪种模式。 */ personal: string; /** 哪些钉钉登录读成过「谁能搜到它」。 */ reach: string; /** 里面只有几个什么都不做的「开网页」，用来挡住没人点就弹出来的网页。 */ shield: string; /** bot 来查要用的地址和口令，每次启动换新，停了就删。 */ ask: string; /** 技能放在了哪些地方，插件被强行结束后靠它认。 */ placed: string; /** 0.3.1 和以前自己写技能源文件的地方，现在只用来认和清。 */ skill: string; /** 要不要装给 AI 的技能。安装工具会预先写它，名字和格式不能改。 */ ai: string; /** dws 自带的技能，拿出来放这里，再链接出去。 */ dwsSkills: string; /** 旧版放的 dws 不删，记着不再提。 */ keptDws: string; /** 面板报来的 Orca 界面语言。 */ locale: string }

/** 注意：Orca 启动插件时只放行少数环境变量，这个变量在真 Orca 里传不进来，主要给测试用。 */
export function homePaths(env: NodeJS.ProcessEnv = process.env): Home {
  const custom = env[HOME_ENV]?.trim()
  if (custom && !path.isAbsolute(custom)) throw told('home.relative', { name: HOME_ENV, value: custom })
  const root = custom || path.join(userHome(), '.dingtalk-orca')
  return { root, config: path.join(root, 'config.json'), data: path.join(root, 'data'), logs: path.join(root, 'logs'), run: path.join(root, 'last-run.json'), issues: path.join(root, 'issues.json'), personal: path.join(root, 'personal.json'), reach: path.join(root, 'reach.json'), shield: path.join(root, 'no-browser'), ask: path.join(root, 'ask.conf'), placed: path.join(root, 'skill.json'), skill: path.join(root, 'skill'), ai: path.join(root, 'ai-skill.json'), dwsSkills: path.join(root, 'dws-skills'), keptDws: path.join(root, 'old-dws-kept'), locale: path.join(root, 'locale.json') }
}
/** 建好目录，权限只给本人。返回做过的调整，给日志用。 */
export function prepareHome(h: Home): string[] {
  const notes: string[] = []
  if (existsSync(h.root)) {
    if (!statSync(h.root).isDirectory()) throw told('home.notFolder', { root: h.root })
    const inside = readdirSync(h.root) // 不是我们的文件夹就不动它，免得改坏别人的权限
    if (inside.length && !inside.some((f) => ['config.json', 'data', 'logs', 'last-run.json', 'issues.json', 'personal.json', 'ai-skill.json'].includes(f))) throw told('home.foreign', { root: h.root })
  }
  for (const d of [h.root, h.data, h.logs]) {
    if (!existsSync(d)) { mkdirSync(d, { recursive: true, mode: 0o700 }); notes.push(forLog(`新建 ${d}`)) }
    tighten(d, 0o700, notes)
  }
  if (existsSync(h.config)) tighten(h.config, 0o600, notes)
  return notes
}
function tighten(p: string, mode: number, notes: string[]): void {
  if (process.platform === 'win32') return // Windows 没有这种权限位，靠用户目录本身的权限
  const now = statSync(p).mode & 0o777
  if (now & ~mode) { chmodSync(p, mode); notes.push(forLog(`${p} 的权限从 ${now.toString(8)} 收紧到 ${mode.toString(8)}`)) }
}
