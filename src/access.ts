// 谁可以找这个机器人。只按使用者给这个绑定选的范围判断，不替 bot 做别的权限判断。
import type { Binding } from './config'
/** isOwner 会作为事实写进给 bot 的消息里。reply 是要回给范围外的人的话，null 就是不回。 */
export type Entry = { allowed: true; isOwner: boolean } | { allowed: false; isOwner: false; reply: string | null }
/** staffId 只能来自钉钉给的发送人 ID，不能来自正文或昵称。 */
export function mayTalk(b: Pick<Binding, 'owner' | 'access'>, staffId: string): Entry {
  const isOwner = !!staffId && b.owner?.staffId === staffId, { who, list, outside, reply } = b.access
  if (isOwner || who === 'everyone' || (who === 'list' && !!staffId && list.some((p) => p.staffId === staffId))) return { allowed: true, isOwner }
  return { allowed: false, isOwner: false, reply: outside === 'reply' ? reply : null }
}
/** 能不能往他那里发文件。先得是能找它的人；名单外的人，哪怕范围是「所有人」也不行。 */
export function mayGetFiles(b: Pick<Binding, 'owner' | 'access'>, staffId: string): boolean {
  const e = mayTalk(b, staffId); return e.allowed && (e.isOwner || (b.access.files === 'list' && !!staffId && b.access.list.some((p) => p.staffId === staffId)))
}
