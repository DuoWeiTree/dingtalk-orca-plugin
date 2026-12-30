// 本机网页：每秒问一次后台有没有变化，把点的按钮告诉后台。通行证只留在这个标签页里。
import { arrows, copy, draw, EVENTS, html, modeOf, tips, toast, unpick } from './common.js'
import { chosen, page, TABS, wipeAsk } from './web-view.js'
/** @import { FieldView, State, WebActions, Actions, Done } from '../protocol' */
/** @import { Ui } from './web-view.js' */
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id)), app = $('app'), dialog = /** @type {HTMLDialogElement} */ ($('wipe'))
const dark = matchMedia('(prefers-color-scheme: dark)'), paint = () => document.documentElement.classList.toggle('dark', dark.matches); paint(); dark.addEventListener('change', paint)
let state = /** @type {State | null} */ (null), fields = /** @type {FieldView[]} */ ([]), version = -1, over = false, wiping = false
/** 还没确认的改动：换一页就作废。 */
const NOTYET = { sure: false, ack: false, pick: '' }
let ui = /** @type {Ui} */ ({ tab: 'connections', bot: '', want: '', agreed: false, manual: false, eye: false, leaving: false, filter: 'all', dirty: false, of: '', ...NOTYET })
const show = () => { if (state && !over) { draw(app, page(state, fields, ui)); if (dialog.open) draw(dialog, wipeAsk(state, wiping)) } }
const change = (/** @type {Partial<Ui>} */ x) => { ui = { ...ui, ...x }; show() }
/** 后台没了，或者通行证作废了：Orca 关过、插件重启过。这一页没法再用，要重新打开。 */
function end(/** @type {string} */ why) { if (over) return; over = true; console.error(why); if (dialog.open) dialog.close(); draw(document.body, html`<div class="gone">请从 Orca 的钉钉面板重新打开</div>`) }
/** @param {string} at @param {RequestInit} o */
const call = (at, o = {}) => fetch(at, { ...o, headers: { 'x-pass': sessionStorage.getItem('pass') ?? '' } })
/** 告诉后台做一件事，做完马上刷新，把结果说出来。
 * @template {keyof (WebActions & Actions)} K @param {K} name @param {unknown} input @returns {Promise<Done>} */
async function act(name, input = {}) {
  const r = await call(`/api/${name}`, { method: 'POST', body: JSON.stringify(input) }); if (r.status === 401) { end('通行证作废了'); return { ok: false, message: '' } }
  if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`)
  const d = /** @type {Done} */ (await r.json()); await pull(); toast(d.message); return d
}
async function pull() {
  const r = await call(`/api/state?v=${version}`); if (r.status === 401) { end('通行证作废了'); return } if (r.status === 204) return
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const x = /** @type {{ v: number; state: State; fields: FieldView[] }} */ (await r.json()); version = x.v; state = x.state; fields = x.fields; show(); settled()
}
/** 刚点过、还没有结果的开关。有结果了说一声；没开成的，那一行自己写着原因。 @type {Map<string, boolean>} */
const waiting = new Map()
function settled() {
  for (const [id, on] of waiting) { const e = state?.events.find((x) => x.id === id), name = EVENTS.find((x) => x[0] === id)?.[1]; if (e?.status === (on ? 'on' : 'off')) toast(`${name}：${on ? '已打开' : '已关闭'}`); if (e?.status !== 'opening') waiting.delete(id) }
}
const input = (/** @type {string} */ find) => /** @type {HTMLInputElement | null} */ (document.querySelector(find)), prefs = () => /** @type {HTMLInputElement[]} */ (Array.from(document.querySelectorAll('[data-in=pref]')))
/** 存好以后，把填过的框换成存下的值。 */
const refill = () => { for (const i of prefs()) i.value = String(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (state?.options ?? {}))[i.dataset.pref ?? '']) }
const save = (/** @type {object} */ x) => { const c = state && chosen(state, ui)?.connection; return c ? act('connection.save', { id: c.id, ...x }) : Promise.resolve({ ok: false, message: '' }) }
/** @type {Record<string, (d: DOMStringMap, el: HTMLElement) => unknown>} */
const acts = {
  copy: (d, el) => copy(d.text ?? '', el),
  tab: (d) => change({ tab: d.id ?? '', want: '', agreed: false, dirty: false, leaving: false, ...NOTYET }),
  bot: (d) => change({ tab: 'connections', bot: d.id ?? '', want: '', agreed: false }),
  who: async (d) => {
    const c = state && chosen(state, ui)?.connection, rank = ['owner', 'list', 'everyone'], to = d.v ?? ''; if (!c) return
    if (to === c.who) return change({ want: '', agreed: false })
    if (rank.indexOf(to) > rank.indexOf(c.who)) return change({ want: to, agreed: false }) // 放宽：先确认
    await save({ who: to }); change({ want: '', agreed: false })
  },
  widen: async (d) => { const r = await act('connection.save', { id: d.c, who: d.v, agreed: ui.agreed }); if (r.ok) change({ want: '', agreed: false }) },
  outside: (d) => save({ outside: d.v }), files: (d) => save({ files: d.v }),
  reply: async (d) => { const i = input('[data-in=reply]'); if (!i) return; const r = await act('connection.save', { id: d.c, reply: i.value }), c = state && chosen(state, ui)?.connection; if (r.ok && c) i.value = c.reply },
  'person-in': (d) => act('person.add', { id: d.c, key: d.id }), 'person-out': (d) => act('person.remove', { id: d.c, key: d.id }), code: (d) => act('owner.code', { id: d.c }),
  manual: () => change({ manual: !ui.manual, eye: false }), eye: () => change({ eye: !ui.eye }),
  join: async () => { const [bot, id, key] = ['#m-bot', '#m-id', '#m-key'].map(input); if (!bot || !id || !key) return; const r = await act('connect.manual', { botId: bot.value, clientId: id.value, clientSecret: key.value }); if (r.ok) { const b = bot.value; id.value = key.value = ''; change({ manual: false, eye: false, bot: b }) } },
  spare: async (d) => { const bot = input('#m-bot'); if (!bot) return; const b = bot.value, r = await act('connect.spare', { botId: b, id: d.id }); if (r.ok) change({ manual: false, bot: b }) },
  event: async (d) => { if (!d.v || !d.id) return; const on = d.v === 'on', r = await act('event.set', { id: d.id, on }); if (r.ok) { waiting.set(d.id, on); settled() } },
  mode: async (d) => { const m = d.v ?? 'off', r = await act('event.mode', { mode: m, botId: d.bot || state?.modeBot?.id || '', agreed: m === 'auto' }); if (r.ok) change(NOTYET) },
  sure: () => { if (state && (modeOf(state).at !== 'auto' || state.companies.some((c) => c.quiet))) change({ sure: true, ack: false }) }, unsure: () => change(NOTYET), 'to-login': () => toast('请在 Orca 右侧「钉钉」面板扫码登录'),
  prefs: async () => { const r = await act('options.save', { values: Object.fromEntries(prefs().map((i) => [i.dataset.pref, i.value])) }); if (r.ok) { change({ dirty: false }); refill() } },
  defaults: async () => { const r = await act('options.save', { values: Object.fromEntries(fields.map((f) => [f.key, ''])) }); if (r.ok) { change({ dirty: false }); refill() } },
  filter: (d) => change({ filter: d.v ?? 'all' }), clear: () => act('issues.clear'), retry: () => act('check.run'), 'to-panel': () => toast('请在 Orca 右侧边栏点「重连」扫码'),
  add: () => toast('请在 Orca 右侧「钉钉」面板扫码加一家公司'), relogin: () => toast('请在 Orca 右侧「钉钉」面板重新登录这家公司'),
  leave: (d) => change(d.id ? { leaving: true, of: d.id } : { leaving: !ui.leaving }), 'login-out': async (d) => { await act('login.out', d.id ? { key: d.id } : {}); change({ leaving: false }) },
  prefer: (d) => act('login.prefer', { key: d.id }), see: (d) => change({ of: d.id ?? '' }), watch: (d) => act('company.watch', { key: d.id, on: d.v === 'on' }), 'company-retry': (d) => act('company.retry', { key: d.id }),
  wipe: () => { if (!state) return; wiping = false; draw(dialog, ''); draw(dialog, wipeAsk(state, false)); dialog.showModal() },
  'wipe-no': () => dialog.close(), 'wipe-yes': async () => { const r = await act('wipe.all', { agreed: wiping, personal: input('#wipe-personal')?.checked ?? false }); dialog.close(); if (r.ok) change({ bot: '', want: '', manual: false }) }
}
const failed = (/** @type {unknown} */ e) => { console.error(e); toast(`没做成：${e instanceof Error ? e.message : String(e)}`) }
let running = false
document.addEventListener('click', async (e) => {
  const el = e.target instanceof Element ? e.target.closest('[data-act]') : null; if (!(el instanceof HTMLButtonElement) || el.disabled || running) return
  const f = acts[el.dataset.act ?? '']; if (!f) return
  running = true; try { await f(el.dataset, el) } catch (x) { failed(x) } finally { running = false }
})
document.addEventListener('input', (e) => {
  const i = e.target; if (!(i instanceof HTMLInputElement)) return
  if (i.dataset.in === 'ack') return change({ ack: i.checked })
  if (i.dataset.in === 'agreed') change({ agreed: i.checked }); else if (i.dataset.in === 'wipe') { wiping = i.checked; show() } else if (i.dataset.in === 'pref' && !ui.dirty) change({ dirty: true })
})
document.addEventListener('change', (e) => {
  const i = e.target; if (!(i instanceof HTMLSelectElement)) return
  if (i.dataset.in === 'pick') change({ pick: i.value })
  else if (i.dataset.in === 'swap' && state) act('event.mode', { mode: state.mode, botId: i.value, agreed: state.mode === 'auto' }).then((r) => { if (!r.ok) unpick(i) }, (x) => { unpick(i); failed(x) }) // 正开着时换 bot
})
document.addEventListener('keydown', (e) => { const g = e.target instanceof Element ? e.target.closest('[role=radiogroup]') : null; if (g) arrows(e, g) }) // 只挪过去，按回车才算选
tips(document.body)
const tick = async () => { if (over) return; try { if (!document.hidden && !running) { await pull(); show() } misses = 0 } catch (e) { if (++misses >= 3) return end(`后台没了：${e instanceof Error ? e.message : e}`) } setTimeout(tick, 1000) }
let misses = 0
const q = new URLSearchParams(location.hash.slice(1)), key = q.get('key'), tab = q.get('tab') ?? ''
history.replaceState(null, '', '/') // 口令用过就作废，也不留在地址栏和历史里
ui = { ...ui, tab: TABS.includes(tab) ? tab : 'connections', bot: q.get('bot') ?? '' }
if (key) { const r = await fetch('/login', { method: 'POST', body: key }); if (r.ok) sessionStorage.setItem('pass', await r.text()); else console.error('口令没通过', r.status) }
await tick()
