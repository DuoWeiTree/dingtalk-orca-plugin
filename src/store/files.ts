import { renameSync, rmSync, writeFileSync } from 'node:fs'
/** 整个换掉一个文件，只有本人能读。先写到旁边再改名，免得写到一半断电留下半截。 */
export function writePrivate(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`
  try { writeFileSync(tmp, text, { mode: 0o600 }); renameSync(tmp, file) } catch (e) { rmSync(tmp, { force: true }); throw e }
}
