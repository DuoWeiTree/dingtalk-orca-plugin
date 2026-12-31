// 本机网页：每秒问一次后台有没有变化，把点的按钮告诉后台。通行证只留在这个标签页里。
// 语言：后台的情况里写着现在用哪种（state.lang）。还没拿到之前、和「请从面板重新打开」那一屏，照最近一次知道的；从来不知道就照浏览器的。
// 后台给的每一句先留着原样，画之前照现在的语言写成字，所以换语言立即生效，正显示着的状态和错误也跟着换。
import { arrows, copy, draw, dress, EVENTS, lang, langOf, localize, modeOf, setLang, t, tips, toast, unpick } from './common.js'
import { chosen, gone, page, TABS, wipeAsk } from './web-view.js'
/** @import { FieldView as RawField, State as Raw, WebActions, Actions } from '../protocol' */
/** @import { Done, FieldView, State } from './common.js' */
/** @import { Ui } from './web-view.js' */
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id)), app = $('app'), dialog = /** @type {HTMLDialogElement} */ ($('wipe'))
const dark = matchMedia('(prefers-color-scheme: dark)'), paint = () => document.documentElement.classList.toggle('dark', dark.matches); paint(); dark.addEventListener('change', paint)
/** 最近一次知道的语言记在这台电脑的浏览器里。存不了（隐私模式之类）也不要紧，只是下次先照浏览器的语言。 */
const KEPT = 'dingtalk.lang'
const kept = () => { try { return localStorage.getItem(KEPT) } catch (e) { console.warn('读不到上次的界面语言', e); return null } }
const keep = () => { try { localStorage.setItem(KEPT, lang()) } catch (e) { console.warn('记不下界面语言', e) } }
setLang(kept() ?? langOf(navigator.language)); dress(t('web.title'))
/** got、gotFields 是后台给的原样；state、fields 是照现在的语言写成字以后的，画的时候用它们。 */
let got = /** @type {Raw | null} */ (null), gotFields = /** @type {RawField[]} */ ([]), state = /** @type {State | null} */ (null), fields = /** @type {FieldView[]} */ ([]), version = -1, over = false, wiping = false
/** 收到后台的情况：先定语言，再把里面每一句写成字。语言变了，页面的标题跟着换，也记下来。 @param {Raw} s @param {RawField[]} f */
function take(s, f) { const was = lang(); got = s; gotFields = f; setLang(s.lang); state = localize(got); fields = localize(gotFields); if (was !== lang()) { console.info(`界面语言换成 ${lang()}（设置里选的是 ${s.language}）`); dress(t('web.title')) } if (kept() !== lang()) keep() }
/** 还没确认的改动：换一页就作废。 */
const NOTYET = { sure: false, ack: false, pick: '' }
let ui = /** @type {Ui} */ ({ tab: 'connections', bot: '', manual: false, eye: false, leaving: false, filter: 'all', dirty: false, of: '', cutting: '', ...NOTYET })
const show = () => { if (state && !over) { draw(app, page(state, fields, ui)); if (dialog.open) draw(dialog, wipeAsk(state, wiping)) } }
const change = (/** @type {Partial<Ui>} */ x) => { ui = { ...ui, ...x }; show() }
/** 后台没了，或者通行证作废了：Orca 关过、插件重启过。这一页没法再用，要重新打开。 */
function end() { if (over) return; over = true; if (dialog.open) dialog.close(); draw(document.body, gone(told)) }
/** 后台每次回应都带着自己是哪一版。没拿到过就是空的，写「v?」。 */
let told = ''
/** @param {string} at @param {RequestInit} o */
const call = async (at, o = {}) => { const r = await fetch(at, { ...o, headers: { 'x-pass': sessionStorage.getItem('pass') ?? '' } }); told = r.headers.get('x-version') ?? told; return r }
/** 告诉后台做一件事，做完马上刷新，把结果说出来。结果里的话照刷新以后的语言写：换语言的那一下，说的就是新语言。
 * @template {keyof (WebActions & Actions)} K @param {K} name @param {unknown} input @returns {Promise<Done>} */
async function act(name, input = {}) {
  const r = await call(`/api/${name}`, { method: 'POST', body: JSON.stringify(input) }); if (r.status === 401) { console.error(`通行证作废了：/api/${name} 回 401`); end(); return { ok: false, message: '' } }
  if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`)
  const raw = /** @type {import('../protocol').Done} */ (await r.json()); await pull(); const d = localize(raw); toast(d.message); return d
}
async function pull() {
  const r = await call(`/api/state?v=${version}`); if (r.status === 401) { console.error('通行证作废了：/api/state 回 401'); end(); return } if (r.status === 204) return
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const x = /** @type {{ v: number; state: Raw; fields: RawField[] }} */ (await r.json()); version = x.v; take(x.state, x.fields); show(); settled()
}
/** 刚点过、还没有结果的开关。有结果了说一声；没开成的，那一行自己写着原因。 @type {Map<string, boolean>} */
const waiting = new Map()
function settled() {
  for (const [id, on] of waiting) { const e = state?.events.find((x) => x.id === id), name = EVENTS().find((x) => x[0] === id)?.[1]; if (e?.status === (on ? 'on' : 'off')) toast(on ? t('web.toast.on', { name }) : t('web.toast.off', { name })); if (e?.status !== 'opening') waiting.delete(id) }
}
const input = (/** @type {string} */ find) => /** @type {HTMLInputElement | null} */ (document.querySelector(find)), prefs = () => /** @type {HTMLInputElement[]} */ (Array.from(document.querySelectorAll('[data-in=pref]')))
/** 存好以后，把填过的框换成存下的值。 */
const refill = () => { for (const i of prefs()) i.value = String(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (state?.options ?? {}))[i.dataset.pref ?? '']) }
/** @type {Record<string, (d: DOMStringMap, el: HTMLElement) => unknown>} */
const acts = {
  copy: (d, el) => copy(d.text ?? '', el),
  tab: (d) => change({ tab: d.id ?? '', dirty: false, leaving: false, cutting: '', ...NOTYET }),
  bot: (d) => change({ tab: 'connections', bot: d.id ?? '' }),
  files: (d) => { const c = state && chosen(state, ui)?.connection; return c && act('connection.save', { id: c.id, files: d.v }) },
  'person-in': (d) => act('person.add', { id: d.c, key: d.id }), 'person-out': (d) => act('person.remove', { id: d.c, key: d.id }), code: (d) => act('owner.code', { id: d.c }), reach: (d) => act('reach.read', { id: d.c }),
  manual: () => change({ manual: !ui.manual, eye: false }), eye: () => change({ eye: !ui.eye }),
  join: async () => { const [bot, id, key] = ['#m-bot', '#m-id', '#m-key'].map(input); if (!bot || !id || !key) return; const r = await act('connect.manual', { botId: bot.value, clientId: id.value, clientSecret: key.value }); if (r.ok) { const b = bot.value; id.value = key.value = ''; change({ manual: false, eye: false, bot: b }) } },
  spare: async (d) => { const bot = input('#m-bot'); if (!bot) return; const b = bot.value, r = await act('connect.spare', { botId: b, id: d.id }); if (r.ok) change({ manual: false, bot: b }) },
  event: async (d) => { if (!d.v || !d.id) return; const on = d.v === 'on', r = await act('event.set', { id: d.id, on }); if (r.ok) { waiting.set(d.id, on); settled() } },
  mode: async (d) => { const m = d.v ?? 'off', r = await act('event.mode', { mode: m, botId: d.bot || state?.modeBot?.id || '', agreed: m === 'auto' }); if (r.ok) change(NOTYET) },
  sure: () => { if (state && (modeOf(state).at !== 'auto' || state.companies.some((c) => c.quiet))) change({ sure: true, ack: false }) }, unsure: () => change(NOTYET), 'to-login': () => toast(t('web.toast.toLogin')),
  prefs: async () => { const r = await act('options.save', { values: Object.fromEntries(prefs().map((i) => [i.dataset.pref, i.value])) }); if (r.ok) { change({ dirty: false }); refill() } },
  defaults: async () => { const r = await act('options.save', { values: Object.fromEntries(fields.map((f) => [f.key, ''])) }); if (r.ok) { change({ dirty: false }); refill() } },
  /** 换界面语言：auto 跟随 Orca。后台存好、定下用哪种，刷新回来的情况里就是新的。 */
  lang: (d) => act('lang.set', { language: d.v ?? 'auto' }),
  filter: (d) => change({ filter: d.v ?? 'all' }), clear: () => act('issues.clear'), retry: () => act('check.run'), 'to-panel': () => toast(t('web.toast.toPanel')),
  add: () => toast(t('web.toast.add')), relogin: () => toast(t('web.toast.relogin')),
  leave: (d) => change(d.id ? { leaving: true, of: d.id } : { leaving: !ui.leaving }), 'login-out': async (d) => { await act('login.out', d.id ? { key: d.id } : {}); change({ leaving: false }) },
  prefer: (d) => act('login.prefer', { key: d.id }), see: (d) => change({ of: d.id ?? '' }), watch: (d) => act('company.watch', { key: d.id, on: d.v === 'on' }), 'company-retry': (d) => act('company.retry', { key: d.id }),
  ai: (d) => act('ai.set', { install: d.v === 'on' }), tool: (d) => change({ cutting: d.id ?? '' }), 'tool-cut': async (d) => { await act('tool.remove', { which: d.id }); change({ cutting: '' }) },
  wipe: () => { if (!state) return; wiping = false; draw(dialog, ''); draw(dialog, wipeAsk(state, false)); dialog.showModal() },
  'wipe-no': () => dialog.close(), 'wipe-yes': async () => { const r = await act('wipe.all', { agreed: wiping, personal: input('#wipe-personal')?.checked ?? false }); dialog.close(); if (r.ok) change({ bot: '', manual: false }) }
}
const failed = (/** @type {unknown} */ e) => { console.error(e); toast(t('ui.toast.failed', { why: e instanceof Error ? e.message : String(e) })) }
let running = false
document.addEventListener('click', async (e) => {
  const el = e.target instanceof Element ? e.target.closest('[data-act]') : null; if (!(el instanceof HTMLButtonElement) || el.disabled || running) return
  const f = acts[el.dataset.act ?? '']; if (!f) return
  running = true; try { await f(el.dataset, el) } catch (x) { failed(x) } finally { running = false }
})
document.addEventListener('input', (e) => {
  const i = e.target; if (!(i instanceof HTMLInputElement)) return
  if (i.dataset.in === 'ack') return change({ ack: i.checked })
  if (i.dataset.in === 'wipe') { wiping = i.checked; show() } else if (i.dataset.in === 'pref' && !ui.dirty) change({ dirty: true })
})
document.addEventListener('change', (e) => {
  const i = e.target; if (!(i instanceof HTMLSelectElement)) return
  if (i.dataset.in === 'pick') change({ pick: i.value })
  else if (i.dataset.in === 'swap' && state) act('event.mode', { mode: state.mode, botId: i.value, agreed: state.mode === 'auto' }).then((r) => { if (!r.ok) unpick(i) }, (x) => { unpick(i); failed(x) }) // 正开着时换 bot
})
document.addEventListener('keydown', (e) => { const g = e.target instanceof Element ? e.target.closest('[role=radiogroup]') : null; if (g) arrows(e, g) }) // 只挪过去，按回车才算选
tips(document.body)
const tick = async () => { if (over) return; try { if (!document.hidden && !running) { await pull(); show() } misses = 0 } catch (e) { console.error(`问后台没问到，第 ${misses + 1} 次`, e); if (++misses >= 3) { console.error('后台没了：连着 3 次没问到，这一页不能再用'); return end() } } setTimeout(tick, 1000) }
let misses = 0
const q = new URLSearchParams(location.hash.slice(1)), key = q.get('key'), tab = q.get('tab') ?? ''
history.replaceState(null, '', '/') // 口令用过就作废，也不留在地址栏和历史里
ui = { ...ui, tab: TABS.includes(tab) ? tab : 'connections', bot: q.get('bot') ?? '' }
if (key) { const r = await fetch('/login', { method: 'POST', body: key }); if (r.ok) sessionStorage.setItem('pass', await r.text()); else console.error('口令没通过', r.status) }
await tick()
if (!over) act('reach.read').catch(failed) // 打开设置时，去看一次钉钉里谁能搜到机器人
