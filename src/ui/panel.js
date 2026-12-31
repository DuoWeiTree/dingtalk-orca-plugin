// 面板：把后台给的情况画出来，把点的按钮告诉后台。停在哪一屏由后台记着，所以切走再切回来不会丢。
// 语言：后台的情况没到之前照 Orca 的界面语言；到了以后照后台说的（state.lang）。后台给的每一句先留着原样，画之前照现在的语言写成字，所以换语言时正显示着的状态和错误会跟着换。
import { arrows, copy, draw, dress, lang, langOf, localize, modeOf, setLang, t, tips, toast, unpick } from './common.js'
import { bare, panel } from './panel-view.js'
/** @import { State as Raw } from '../protocol' */
/** @import { Opened, State } from './common.js' */
/** @import { Ui } from './panel-view.js' */
const frame = /** @type {HTMLElement} */ (document.getElementById('frame')), mount = /** @type {HTMLElement} */ (document.getElementById('mount'))
/** Orca 的界面语言；拿不到就照浏览器的。 */
const locale = () => orca.locale || navigator.language
/** 页面自己的语言标记、标题、读屏的名字，照现在的语言。 */
const named = () => { dress(t('name')); frame.setAttribute('aria-label', t('name')) }
setLang(langOf(locale())); named()
/** 问后台。给人看的话，收到就照现在的语言写成字。 @template {keyof import('orca').PluginRequests} K @param {K} name @param {import('orca').PluginRequestArgs<K>} args */
const ask = async (name, ...args) => localize(await orca.plugin.request(name, ...args))
/** 切模式的轻面板收着时的样子。没确认的改动，收起来就作废。 */
const SHUT = { modes: false, sure: false, ack: false, pick: '' }
/** got 是后台给的原样；state 是照现在的语言写成字以后的，画的时候用它。 */
let got = /** @type {Raw | null} */ (null), state = /** @type {State | null} */ (null), ui = /** @type {Ui} */ ({ drawer: false, open: '', asking: '', busy: '', menu: '', of: '', redo: '', ...SHUT })
/** 收到后台的情况：先定语言，再把里面每一句写成字。语言变了，页面的标题也跟着换。 @param {Raw} s */
function take(s) { const was = lang(); got = s; setLang(s.lang); state = localize(s); if (was !== lang()) { console.info(`界面语言换成 ${lang()}（设置里选的是 ${s.language}）`); named() } }
const show = () => { if (state) draw(mount, panel(state, ui)) }
const change = (/** @type {Partial<Ui>} */ x) => { ui = { ...ui, ...x }; show() }
const failed = (/** @type {unknown} */ e) => { console.error(e); toast(t('ui.toast.failed', { why: e instanceof Error ? e.message : String(e) })) }
/** 浏览器没打开的话，改用 Orca 自带的办法，它会先问一句。 @param {Promise<Opened>} job */
async function open(job) {
  const d = await job; if (d.ok || !d.url) { if (!d.ok) toast(d.message); return }
  if (!orca.shell) { toast(d.message); return }
  const r = await orca.shell.openExternal(d.url); if (!r.opened && r.reason !== 'cancelled') toast(d.message)
}
/** 开始登录。web 是在浏览器里登录，不是就出二维码；agreed 是点了「下载」。 @param {boolean} web */
const begin = async (web, redo = ui.redo, agreed = false) => { change({ menu: '', drawer: false, redo, ...SHUT }); const r = await ask('login.start', { web, agreed }); if (!r.ok && state?.view.at !== 'login') toast(r.message) }
/** @type {Record<string, (d: DOMStringMap, el: HTMLElement) => unknown>} */
const acts = {
  copy: (d, el) => copy(d.text ?? '', el),
  drawer: () => change({ drawer: !ui.drawer, ...SHUT }),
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
  menu: (d) => { const of = d.id ?? ''; change({ menu: d.v === 'ask' || d.v === 'open' ? d.v : ui.menu && ui.of === of ? '' : 'open', of, drawer: false, ...SHUT }); settle() },
  prefer: async (d) => { change({ menu: '' }); toast((await ask('login.prefer', { key: d.id ?? '' })).message) },
  'company-retry': async (d) => { const r = await ask('company.retry', { key: d.id ?? '' }); if (r.message) toast(r.message) },
  join: () => { change({ ...SHUT, modes: true, sure: true, menu: '', drawer: false }); mount.querySelector('[data-in=ack]')?.scrollIntoView({ block: 'nearest' }) },
  modes: (d) => { if (ui.modes && d.v !== 'open') return shut(); change({ ...SHUT, modes: true, menu: '', drawer: false }); onto() },
  sure: () => { if (!state || (modeOf(state).at === 'auto' && !state.companies.some((c) => c.quiet))) return; change({ sure: true, ack: false }); mount.querySelector('[data-in=ack]')?.scrollIntoView({ block: 'nearest' }) }, unsure: () => { change({ sure: false, ack: false, pick: '' }); onto() },
  mode: async (d) => {
    const m = d.v ?? 'off', r = await ask('event.mode', { mode: m, botId: d.bot || state?.modeBot?.id || '', agreed: m === 'auto' }); if (!r.ok) return toast(r.message)
    shut(); toast(r.message)
  },
  login: () => begin(false, state?.view.at === 'login' ? ui.redo : ''), 'login-web': () => begin(true), get: (d) => begin(d.v === 'web', ui.redo, true),
  'ai-yes': async () => { const r = await ask('ai.set', { install: true }); toast(r.message) }, 'ai-no': async () => { const r = await ask('ai.set', { install: false }); if (!r.ok) toast(r.message) }, 'tool-keep': async () => { const r = await ask('tool.keep'); if (!r.ok) toast(r.message) }, relogin: (d) => begin(false, d.org ?? ''),
  'login-close': () => ask('login.close'), 'login-open': () => open(ask('login.open')),
  'login-out': async () => { const r = await ask('login.out', ui.of ? { key: ui.of } : {}); change({ menu: '' }); toast(r.message) }
}
/** 账号菜单开、收、换一屏以后，键盘接着停在该停的地方：打开停第一项，问要不要退出时停「取消」，收起回到「⋯」。 */
const settle = () => /** @type {HTMLElement | null} */ (mount.querySelector(ui.menu === 'ask' ? '.menu-confirm [data-v=open]' : ui.menu ? '.menu-item' : `.icon-btn[data-act=menu]${ui.of ? `[data-id="${CSS.escape(ui.of)}"]` : ''}`))?.focus()
/** 收起切模式的轻面板，键盘回到底栏的胶囊。 */
const shut = () => { change(SHUT); /** @type {HTMLElement | null} */ (mount.querySelector('#modes'))?.focus() }
/** 打开以后，键盘停在当前这一种上。 */
const onto = () => /** @type {HTMLElement | null} */ (mount.querySelector('.mode-opt[aria-checked=true]:not(:disabled)') ?? mount.querySelector('.mode-opt:not(:disabled)'))?.focus()
document.addEventListener('keydown', (e) => {
  const opts = e.target instanceof Element ? e.target.closest('.mode-opts') : null; if (opts) arrows(e, opts)
  const menu = mount.querySelector('.popover-menu'); if (menu) arrows(e, menu)
  if (e.key !== 'Escape') return
  if (ui.modes) shut(); else if (ui.menu) { change({ menu: '' }); settle() } else if (ui.asking) change({ asking: '' }); else if (ui.drawer) change({ drawer: false })
})
let running = false
mount.addEventListener('click', async (e) => {
  if (ui.menu && e.target instanceof Element && !e.target.closest('.popover-menu,[data-act=menu]')) change({ menu: '' }) // 点别处就收起账号菜单
  const el = e.target instanceof Element ? e.target.closest('[data-act]') : null; if (ui.modes && e.target instanceof Element && !e.target.closest('.mode-pop,[data-act=modes]')) { if (el) change(SHUT); else shut() } // 点外面也收起
  if (!(el instanceof HTMLButtonElement) || el.disabled) return
  const name = el.dataset.act ?? '', slow = ['cut', 'retry', 'login-out', 'mode', 'prefer', 'company-retry', 'ai-no', 'tool-keep'].includes(name); if (slow && running) return
  if (slow) { running = true; el.disabled = true }
  try { await acts[name]?.(el.dataset, el) } catch (x) { failed(x) } finally { if (slow) { running = false; el.disabled = false } }
})
mount.addEventListener('change', (e) => {
  const i = e.target; if (i instanceof HTMLInputElement && i.dataset.in === 'ack') return change({ ack: i.checked }); if (!(i instanceof HTMLSelectElement)) return
  if (i.dataset.in === 'pick') change({ pick: i.value })
  else if (i.dataset.in === 'swap' && state) ask('event.mode', { mode: state.mode, botId: i.value, agreed: state.mode === 'auto' }).then((r) => { toast(r.message); if (!r.ok) unpick(i) }, (x) => { unpick(i); failed(x) })
})
orca.plugin.on('state.changed', (s) => {
  const fresh = got ? s.rows.filter((r) => r.foundAt && !got?.rows.some((o) => o.botId === r.botId)) : []; take(s); show()
  if (fresh.length) toast(t('panel.toast.found', { names: fresh.map((r) => r.botName) }))
})
tips(frame)
/** 装着的是哪一版，面板自己从清单里读：后台没起来时也看得到。读不到就写「v?」。 */
const installed = fetch('../../orca-plugin.json', { cache: 'no-store' }).then(async (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return String(/** @type {{ version?: unknown }} */ (await r.json()).version ?? '') }).catch((/** @type {unknown} */ e) => { console.error('面板读不到 orca-plugin.json 里的版本号', e); return '' })
/** 后台没有回应时它说的原因：null 是还在等，空的是没说原因。画的时候才照现在的语言写。 */
let dead = /** @type {string | null} */ (null)
const waitFor = async () => { const v = await installed; if (!state) draw(mount, bare(v, dead === null ? '' : dead || t('panel.bare.noReason'))) }
waitFor()
/** 每次都把 Orca 的界面语言带上：后台照它定状态栏和本机网页的语言，Orca 换了语言也跟得上。 */
const here = () => { ask('panel.here', { locale: locale() }).catch((/** @type {unknown} */ e) => console.error('后台没回应 panel.here', e)) }
// 先报语言，再要情况：后台照先后办，拿到的第一份情况就已经是报过以后的，不会先闪一下别的语言
here(); setInterval(here, 5000)
orca.plugin.request('state.get').then((s) => { if (!got) take(s); show() }, (/** @type {Error} */ e) => { console.error('后台没有回应 state.get', e); dead = e.message || ''; return waitFor() })
setInterval(show, 1000) // 倒计时、「几分钟前」
