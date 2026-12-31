// 机器人密钥：每个绑定一份，只存在 Orca 给插件的机密存储里，由系统密码库加密。用不了就不存，不退回到文件。
import type { OrcaWorkerApi } from 'orca/worker'
import type { Ticket } from './dingtalk/registration'
import { told } from './text'
const key = (bindingId: string): string => `robot.clientSecret.${bindingId}`
type Host = Pick<OrcaWorkerApi, 'secrets' | 'host'>
export const canKeep = async (orca: Host): Promise<boolean> => (await orca.host.call('secrets.protection', {})).status === 'os-keyring'
export const readSecret = (orca: Host, bindingId: string): Promise<string | null> => orca.secrets.get(key(bindingId))
export const clearSecret = (orca: Host, bindingId: string): Promise<void> => orca.secrets.delete(key(bindingId))
export async function keepSecret(orca: Host, bindingId: string, value: string): Promise<void> {
  await orca.secrets.set(key(bindingId), value)
  if (await orca.secrets.get(key(bindingId)) !== value) throw told('secret.mismatch')
}
// 正在等扫码的那一次。插件中途重启（Orca 重开、更新）后接着等，免得机器人建好了却没人接。里面的编号能换出密钥，所以也存在这里。
const PENDING = 'connect.pending'
/** at：什么时候出的码。旧版存下的没有。 */
export type Pending = { botId: string; botName: string; ticket: Ticket; at?: number }
export const keepPending = (orca: Host, p: Pending): Promise<void> => orca.secrets.set(PENDING, JSON.stringify(p))
export const clearPending = (orca: Host): Promise<void> => orca.secrets.delete(PENDING)
export async function readPending(orca: Host): Promise<Pending | null> { const s = await orca.secrets.get(PENDING); return s ? JSON.parse(s) as Pending : null }
// 钉钉随消息给的临时回复地址，拿到它就能往那个会话里发话（约 90 分钟内）。插件重启后还要用来回答，所以也按密钥存。
const hooks = (bindingId: string): string => `robot.replyHooks.${bindingId}`
export const keepHooks = (orca: Host, bindingId: string, value: string): Promise<void> => orca.secrets.set(hooks(bindingId), value)
export const readHooks = (orca: Host, bindingId: string): Promise<string | null> => orca.secrets.get(hooks(bindingId))
export const clearHooks = (orca: Host, bindingId: string): Promise<void> => orca.secrets.delete(hooks(bindingId))
