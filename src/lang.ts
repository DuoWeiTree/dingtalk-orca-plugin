// 后台用哪种语言。设置里选了就照选的；选「跟随 Orca」就照面板报来的 Orca 界面语言；面板还没报过，就照这台电脑的系统语言。
// 从不分语言的旧版升上来的，面板报之前先用中文：那时界面一直是中文，不能升级完忽然变成英文。
import { existsSync, readFileSync } from 'node:fs'
import { explain, type Log } from './log'
import { writePrivate } from './store/files'
import { langOf, type Lang } from './text'
export const LANGUAGES = ['auto', 'zh', 'en'] as const
export type Language = typeof LANGUAGES[number]
export const isLanguage = (v: unknown): v is Language => (LANGUAGES as readonly unknown[]).includes(v)
/** 系统语言。Orca 启动插件时只放行少数环境变量，Linux 上常常拿不到，这时得到的是英文。 */
export const systemLocale = (env: NodeJS.ProcessEnv = process.env): string => env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
/** orca：面板报来的 Orca 界面语言，没报过是空的。upgraded：旧版升上来、面板还没报过。 */
export const pickLang = (setting: Language, orca: string, upgraded: boolean, system: string): Lang => (setting === 'zh' || setting === 'en' ? setting : orca ? langOf(orca) : upgraded ? 'zh' : langOf(system))
/** 记着的 Orca 界面语言。文件没有就是 null；读不出来当作没有，原因写日志。 */
export function readLocale(file: string, log: Pick<Log, 'say'>): { orca: string } | null {
  if (!existsSync(file)) return null
  try { const x = JSON.parse(readFileSync(file, 'utf8')) as { orca?: unknown } | null; return { orca: typeof x?.orca === 'string' ? x.orca.slice(0, 40) : '' } } catch (e) { log.say(`记着的 Orca 界面语言读不出来，当作没记过：${file}，${e instanceof SyntaxError ? '不是正确的 JSON' : explain(e)}`); return null }
}
export function keepLocale(file: string, orca: string, log: Pick<Log, 'say'>): void {
  try { writePrivate(file, JSON.stringify({ orca })) } catch (e) { log.say(`Orca 界面语言没记下来，下次启动要等面板再报一次：${file}，${explain(e)}`) }
}
