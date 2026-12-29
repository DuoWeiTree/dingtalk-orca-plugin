// 面板：把后台给的情况画出来，把点的按钮告诉后台。停在哪一屏由后台记着，所以切走再切回来不会丢。
import { arrows, copy, draw, html, tips, toast } from './common.js'
import { panel } from './panel-view.js'
/** @import { Opened, State } from '../protocol' */
/** @import { Ui } from './panel-view.js' */
const frame = /** @type {HTMLElement} */ (document.getElementById('frame')), mount = /** @type {HTMLElement} */ (document.getElementById('mount')), ask = orca.plugin.request
let state = /** @type {State | null} */ (null), ui = /** @type {Ui} */ ({ drawer: false, open: '', asking: '', busy: '', menu: '' })
const show = () => { if (state) draw(mount, panel(state, ui)) }
const change = (/** @type {Partial<Ui>} */ x) => { ui = { ...ui, ...x }; show() }
const failed = (/** @type {unknown} */ e) => { console.error(e); toast(`没做成：${e instanceof Error ? e.message : String(e)}`) }
/** 浏览器没打开的话，改用 Orca 自带的办法，它会先问一句。 @param {Promise<Opened>} job */
async function open(job) {
  const d = await job; if (d.ok || !d.url) { if (!d.ok) toast(d.message); return }
  if (!orca.shell) { toast(d.message); return }
  const r = await orca.shell.openExternal(d.url); if (!r.opened && r.reason !== 'cancelled') toast(d.message)
}
/** @type {Record<string, (d: DOMStringMap, el: HTMLElement) => unknown>} */
const acts = {
  copy: (d, el) => copy(d.text ?? '', el),
  drawer: () => change({ drawer: !ui.drawer }),
  toggle: (d) => change({ open: ui.open === d.id ? '' : d.id ?? '' }),
  'ask-cut': (d) => change({ asking: d.id ?? '' }),
  back: () => ask('view.set', { at: 'list' }),
  resume: (d) => ask('view.set', { at: 'connect', botId: d.id ?? '' }),
  connect: async (d) => { change({ drawer: false, open: '' }); const r = await ask('connect.scan', { botId: d.id ?? '' }); if (!r.ok && state?.view.at === 'list') toast(r.message) },
  cancel: async () => toast((await ask('connect.cancel')).message),
  cut: async (d) => { const r = await ask('connection.remove', { id: d.id ?? '' }); change({ asking: '', open: '' }); toast(r.message) },
  retry: async () => { const r = await ask('check.run'); if (!r.ok) toast(r.message) },
  web: (d) => open(ask('web.open', { ...(d.tab && { tab: d.tab }), ...(d.bot && { bot: d.bot }) })),
  'scan-open': () => open(ask('scan.open')),
  menu: (d) => { change({ menu: d.v === 'ask' || d.v === 'open' ? d.v : ui.menu ? '' : 'open' }); settle() },
  login: async () => { change({ menu: '', drawer: false }); const r = await ask('login.start'); if (!r.ok && state?.view.at !== 'login') toast(r.message) },
  'login-close': () => ask('login.close'), 'login-open': () => open(ask('login.open')),
  'login-out': async () => { const r = await ask('login.out'); change({ menu: '' }); toast(r.message) }
}
/** 账号菜单开、收、换一屏以后，键盘接着停在该停的地方：打开停第一项，问要不要退出时停「取消」，收起回到「⋯」。 */
const settle = () => /** @type {HTMLElement | null} */ (mount.querySelector(ui.menu === 'ask' ? '.menu-confirm [data-v=open]' : ui.menu ? '.menu-item' : '.icon-btn[data-act=menu]'))?.focus()
document.addEventListener('keydown', (e) => {
  const menu = mount.querySelector('.popover-menu'); if (menu) arrows(e, menu)
  if (e.key !== 'Escape') return
  if (ui.menu) { change({ menu: '' }); settle() } else if (ui.asking) change({ asking: '' }); else if (ui.drawer) change({ drawer: false })
})
let running = false
mount.addEventListener('click', async (e) => {
  if (ui.menu && e.target instanceof Element && !e.target.closest('.popover-menu,[data-act=menu]')) change({ menu: '' }) // 点别处就收起账号菜单
  const el = e.target instanceof Element ? e.target.closest('[data-act]') : null; if (!(el instanceof HTMLButtonElement) || el.disabled) return
  const name = el.dataset.act ?? '', slow = ['cut', 'retry', 'login-out'].includes(name); if (slow && running) return
  if (slow) { running = true; el.disabled = true }
  try { await acts[name]?.(el.dataset, el) } catch (x) { failed(x) } finally { if (slow) { running = false; el.disabled = false } }
})
orca.plugin.on('state.changed', (s) => {
  const fresh = state ? s.rows.filter((r) => r.foundAt && !state?.rows.some((o) => o.botId === r.botId)) : []; state = s; show()
  if (fresh.length) toast(`已自动发现新建的 bot：${fresh.map((r) => r.botName).join('、')}`)
})
tips(frame)
ask('state.get').then((s) => { state ??= s; show() }, (/** @type {Error} */ e) => { console.error(e); draw(mount, html`<div class="center-stage"><div class="center-card"><h1 class="stage-title">插件后台没有回应</h1><p class="stage-sub">${e.message}</p></div></div>`) })
setInterval(show, 1000) // 倒计时、「几分钟前」
const here = () => { ask('panel.here').catch((/** @type {unknown} */ e) => console.error('后台没回应', e)) }
here(); setInterval(here, 5000)
