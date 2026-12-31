// 发消息来的人是不是主人，能不能往他那里发文件。谁找得到机器人归钉钉管，发来的都交给 bot。
import type { Binding } from './config'
/** 会作为事实写进给 bot 的消息里。staffId 只能来自钉钉给的发送人 ID，不能来自正文或昵称。 */
export const isOwner = (b: Pick<Binding, 'owner'>, staffId: string): boolean => !!staffId && b.owner?.staffId === staffId
export const inList = (b: Pick<Binding, 'access'>, staffId: string): boolean => !!staffId && b.access.list.some((p) => p.staffId === staffId)
/** 能不能往他那里发文件：主人可以；名单里的人，选了「主人和名单里的人」才可以；别人只收得到文字。 */
export const mayGetFiles = (b: Pick<Binding, 'owner' | 'access'>, staffId: string): boolean => isOwner(b, staffId) || (b.access.files === 'list' && inList(b, staffId))
