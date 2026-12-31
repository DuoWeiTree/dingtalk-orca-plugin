// 盯着 Orca 放 bot 的文件夹：新建、删掉 bot 时马上知道。只看有没有动静，不读里面的内容。盯不了也不要紧，还有定时核对。
import { existsSync, watch, type FSWatcher } from 'node:fs'
import path from 'node:path'
import { userHome } from '../home'
import { explain, type Log } from '../log'
import { forLog } from '../text'
export function watchBots(onChange: () => void, log: Log) {
  // Orca 一般放在 ~/.orca；自己指定了数据位置的（例如测试用的另一份）放在那里面。两处都看，有哪个盯哪个
  const dirs = [...new Set([process.env.ORCA_USER_DATA_PATH, path.join(userHome(), '.orca')].flatMap((d) => (d ? [path.join(d, 'bots')] : [])))], on = new Map<string, FSWatcher>(), said = new Set<string>()
  /** 同一句只写一次日志。 */
  const once = (s: string): void => { if (!said.has(s)) { said.add(s); log.say(s) } }
  return {
    /** 还没盯上就再试一次，例如第一个 bot 刚建好时才有这个文件夹。 */
    start(): void {
      for (const dir of dirs) {
        if (on.has(dir) || !existsSync(dir)) continue
        const lost = (e: unknown): void => { on.get(dir)?.close(); on.delete(dir); once(forLog(`盯不了放 bot 的文件夹 ${dir}，只靠定时核对：${explain(e)}`)) }
        try { const w = watch(dir, { persistent: false }, onChange); on.set(dir, w); w.on('error', lost); once(forLog(`开始盯着放 bot 的文件夹：${dir}`)) } catch (e) { lost(e) }
      }
      if (!on.size) once(forLog(`没找到放 bot 的文件夹，只靠定时核对。找过：${dirs.join('、')}`))
    },
    stop(): void { for (const w of on.values()) w.close(); on.clear() }
  }
}
