// 登录着几家时，同一件事只由一家提醒。整台电脑共用这一份：查和记是一步做完的，两家同时来问，也只有一家得到「没人说过」。
// 只记在内存里就够：插件重开以后，每家都从那一刻重新算起，以前的本来就不会再说。
const NEAR = 60000, MOST = 3000
/** key 是哪一家；also 是对上过这一次的别家：一家只能对上一次，它自己又来一次就是又变了一次。 */
type Seen = { key: string; at: number; also: Set<string> }
export function createOnce() {
  const all = new Map<string, Seen[]>()
  return {
    /** key 这一家要说 what 这件事，它是 at 那时发生的。返回已经说过它的那一家，空的就是没人说过，这就算它说了。 */
    first(key: string, what: string, at: number): string {
      const l = all.get(what) ?? [], near = l.filter((x) => x.key !== key && !x.also.has(key) && Math.abs(x.at - at) <= NEAR).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]
      if (near) { near.also.add(key); return near.key } all.delete(what); all.set(what, [...l, { key, at, also: new Set<string>() }].slice(-20)); if (all.size > MOST) all.delete(all.keys().next().value!); return ''
    }
  }
}
