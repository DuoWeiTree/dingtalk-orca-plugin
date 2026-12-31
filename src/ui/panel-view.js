// 面板长什么样：给它现在的情况，返回网页代码。不碰页面，也不联网。字都从 i18n 取，照现在的语言。
import { ago, clock, forColleague, html, ICONS, lasted, leaveAsk, left, modeName, modeOf, MODES, needSkill, quietTip, several, stopped, t, tHtml, versionOf } from './common.js'
/** @import { BotRow, Company, Scan, State } from './common.js' */
/** 只在这一次打开里有用的：异常展开没有、哪一行展开着、哪一行在问要不要断开、账号菜单（ask 是在问要不要退出）；modes 是切模式的轻面板开着，sure 是在问要不要开全自动，ack 是勾了没有，pick 是下拉框里选的 bot；of 是菜单开在哪一家上，redo 是正在重新登录的那一家的名字。 @typedef {{ modes: boolean; sure: boolean; ack: boolean; pick: string; drawer: boolean; open: string; asking: string; busy: string; menu: '' | 'open' | 'ask'; of: string; redo: string }} Ui */
/** 插件名和版本号，面板每一屏的顶上都有。 @param {string} v */
const plugin = (v) => html`<span class="plugin-id"><span class="plugin-name">${t('name')}</span>${versionOf(v)}</span>`
/** 还没拿到后台给的情况：why 空的是正在等，不空是后台没有回应。版本号由面板自己从装着的清单里读。 @param {string} version @param {string} why */
export const bare = (version, why) => html`<header class="sub-header" data-key="head">${plugin(version)}</header><div class="center-stage" data-key="bare"><div class="center-card">${why ? html`<h1 class="stage-title">${t('panel.bare.title')}</h1><p class="stage-sub">${why}</p>` : html`<span class="spinner"></span>`}</div></div>`
/** @param {State} s @param {Ui} ui */
export function panel(s, ui, now = Date.now()) {
  const v = s.view, r = v.at === 'connect' ? s.rows.find((x) => x.botId === v.botId) : undefined, c = r && s.scan?.botId === r.botId ? s.scan : null
  return v.at === 'login' ? login(s, now, ui.redo) : r && c ? connect(c, r, now, s.version) : list(s, ui, now)
}
/** 登录的每一步。登录只是给 bot 用钉钉的，不登录也能连机器人，所以每一屏都回得去。 @param {State} s @param {number} now @param {string} redo */
function login(s, now, redo) {
  const l = s.login, c = l.step, at = c?.status ?? 'ENV', shared = t('panel.login.shared')
  const page = (/** @type {string} */ key, /** @type {unknown} */ body) => html`<div class="sub-header" data-key="head">${at !== 'SUCCESS' && html`<button type="button" class="back-btn" data-act="login-close">${ICONS.back}<span>${t('ui.back')}</span></button>`}${plugin(s.version)}</div><div class="center-stage view-enter" data-key="login-${key}"><div class="center-card">${body}</div></div>`
  const again = (/** @type {string} */ text, icon = true) => html`<div class="action-row"><button type="button" class="btn btn-primary" data-act="${c?.web ? 'login-web' : 'login'}">${icon && ICONS.refresh}<span>${text}</span></button></div>`
  if (at === 'ASK' && c?.tool) return page('ask', html`<div class="brand-emblem small">${ICONS.brand}</div><h1 class="stage-title">${t('panel.login.ask.title')}</h1><p class="stage-sub">${t('panel.login.ask.sub')}</p>
      <dl class="get-card"><div><dt>${t('panel.login.ask.version')}</dt><dd class="tabular">${c.tool.version}</dd></div><div><dt>${t('panel.login.ask.size')}</dt><dd class="tabular">${t('panel.login.ask.mb', { mb: c.tool.mb })}</dd></div><div><dt>${t('panel.login.ask.from')}</dt><dd>${c.tool.from}</dd></div><div><dt>${t('panel.login.ask.place')}</dt><dd>${c.tool.place}</dd></div></dl>
      <div class="action-row"><button type="button" class="btn btn-primary" data-act="get" data-v="${c.web ? 'web' : ''}">${t('panel.login.ask.yes')}</button><button type="button" class="btn btn-secondary" data-act="login-close">${t('panel.login.ask.no')}</button></div>`)
  if (at === 'ENV' || at === 'TOOL' || at === 'CODE') {
    const now = ['ENV', 'TOOL', 'CODE'].indexOf(at)
    return page('prep', html`<div class="brand-emblem">${ICONS.brand}</div><h1 class="stage-title">${t('panel.login.prep.title')}</h1><p class="stage-sub">${shared}</p>
      <div class="prep-card"><div class="progress-track"><div class="progress-fill at-${now}"></div></div><div class="prep-steps">${[t('panel.login.prep.env'), t('panel.login.prep.tool'), t('panel.login.prep.code')].map((step, i) => html`<div class="prep-step ${i < now ? 'done' : i === now ? 'active' : ''}">${i < now ? html`<span class="ok-mark">${ICONS.check}</span>` : i === now ? html`<span class="spinner"></span>` : html`<span class="prep-dot">·</span>`}<span>${step}</span></div>`)}</div></div>`)
  }
  if (c && (at === 'WAITING' || at === 'EXPIRED')) return page(at + c.n, html`
    <div class="brand-emblem small">${ICONS.brand}</div><h1 class="stage-title">${!l.all.length ? t('panel.login.scan.title') : redo ? t('panel.login.scan.redo', { org: redo }) : t('panel.login.scan.another')}</h1>
    ${at === 'EXPIRED' ? html`<p class="stage-sub">${t('panel.login.scan.expired')}</p><div class="qr-wrap is-dimmed">${c.qr && picture(c.qr)}<div class="qr-overlay"><button type="button" class="btn btn-primary btn-sm" data-act="login">${ICONS.refresh}<span>${t('ui.newCodeLong')}</span></button></div></div>`
      : html`<p class="stage-sub ${l.all.length > 0 && 'wide'}"><span>${!l.all.length ? t('panel.login.scan.how') : redo ? t('panel.login.scan.howRedo') : t('panel.login.scan.howAnother')}</span>${!l.all.length && html`<button class="help-chip" type="button" data-tip="${t('panel.login.scan.help')}">?</button>`}</p>
        <button type="button" class="qr-wrap" data-act="login-open" data-tip="${t('ui.qrTip')}" aria-label="${t('ui.openInBrowser')}">${c.qr && picture(c.qr)}</button>
        <div class="qr-meta"><span class="countdown-pill tabular">${t('ui.validFor', { left: left(c.expiresAt, now) })}</span><button type="button" class="btn btn-ghost btn-xs" data-act="login">${ICONS.refresh}<span>${t('ui.newCode')}</span></button></div>
        ${c.message ? html`<p class="stage-sub warn" role="status">${c.message}</p>` : html`<span class="scope-tag">${shared}</span>`}`}`)
  const done = c?.who ?? l.who
  if (at === 'SUCCESS' && done) return page('done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">${t('panel.login.done.title')}</h1>
    <div class="meta-strip"><strong class="strong">${done.name}</strong>${done.org && html`<span class="meta-strip-sep"></span><span>${done.org}</span>`}</div><span class="scope-tag">${t('panel.login.done.scope')}</span>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login-close">${t('panel.login.done.go')}</button></div>`)
  if (at === 'OFFLINE') return page('offline', html`<div class="brand-emblem warn">${ICONS.wifiOff}</div><h1 class="stage-title">${t('panel.login.offline.title')}</h1><p class="stage-sub">${t('panel.login.offline.sub')}</p>${again(t('ui.retry'))}`)
  const qrInstead = (kind = 'btn-ghost') => html`<button type="button" class="btn ${kind}" data-act="login">${t('panel.login.useQr')}</button>`, waiting = (/** @type {string} */ text) => html`<div class="meta-strip"><span class="spinner"></span><span>${text}</span></div>`, reopen = (/** @type {string} */ text) => html`<button type="button" class="btn btn-secondary" data-act="login-open">${ICONS.external}<span>${text}</span></button>`
  if (at === 'DENIED' || at === 'LIMITED') return page('denied', html`<div class="brand-emblem danger small">${ICONS.lock}</div><h1 class="stage-title">${t('panel.login.denied.title')}</h1>
    <blockquote class="quote"><span>${t('panel.login.denied.says')}</span>${c?.message}</blockquote>
    <p class="stage-sub wide"><span>${tHtml(at === 'LIMITED' ? 'panel.login.denied.notYou' : 'panel.login.denied.notYet', { admin: c?.admin ? tHtml('panel.login.denied.admin', { name: html`<strong class="strong">${c.admin}</strong>` }) : '' })}</span></p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login-web" data-tip="${t('panel.login.denied.webTip')}">${t('panel.login.denied.web')}</button><button type="button" class="btn btn-secondary" data-act="login">${t('ui.rescan')}</button></div>
    <button type="button" class="quiet-action" data-act="copy" data-text="${t('panel.login.forAdmin')}">${ICONS.copy}<span>${t('panel.login.denied.copy')}</span></button>`)
  if (at === 'BROWSER') return page('web', html`<div class="brand-emblem">${ICONS.browser}</div><h1 class="stage-title">${t('panel.login.browser.title')}</h1><p class="stage-sub">${t('panel.login.browser.sub')}</p>${waiting(t('panel.login.browser.waiting'))}<div class="action-row">${reopen(t('panel.login.browser.reopen'))}${qrInstead()}</div>`)
  if (at === 'UNOPENED') return page('unopened', html`<div class="brand-emblem warn">${ICONS.link}</div><h1 class="stage-title">${t('panel.login.unopened.title')}</h1><p class="stage-sub wide">${t('panel.login.unopened.sub')}</p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="copy" data-text="${c?.link}">${ICONS.copy}<span>${t('panel.login.unopened.copy')}</span></button>${qrInstead('btn-secondary')}</div>`)
  if (at === 'APPLY') return page('apply', html`<div class="brand-emblem warn">${ICONS.building}</div><h1 class="stage-title">${t('panel.login.apply.title')}</h1><p class="stage-sub wide">${t('panel.login.apply.sub')}</p>${waiting(t('panel.login.apply.waiting'))}<div class="action-row">${reopen(t('panel.login.apply.reopen'))}${qrInstead()}</div>`)
  if (at === 'APPROVING') return page('approving', html`<div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">${t('panel.login.approving.title')}</h1><p class="stage-sub wide">${t('panel.login.approving.sub')}</p>${waiting(t('panel.login.approving.waiting'))}<div class="action-row"><button type="button" class="btn btn-ghost btn-sm" data-act="login-close">${t('panel.login.approving.cancel')}</button></div>`)
  if (at === 'UNAPPROVED') return page('unapproved', html`<div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">${t('panel.login.unapproved.title')}</h1><p class="stage-sub">${t('panel.login.unapproved.sub')}</p><div class="action-row"><button type="button" class="btn btn-primary" data-act="login-web">${t('ui.relogin')}</button>${qrInstead('btn-secondary')}</div>`)
  return page('failed', html`<div class="brand-emblem danger">${ICONS.alertLg}</div><h1 class="stage-title">${t('panel.notConnected')}</h1><p class="stage-sub wide">${c?.message}</p>${again(t('ui.retry'))}`)
}
/** 顶上那一条：登录着的是谁。 @param {State} s @param {Ui} ui @param {unknown} issues */
function account(s, ui, issues) {
  if (several(s)) return companies(s, ui, issues)
  const w = s.login.who
  if (!w) return html`<header class="account-bar" data-key="account"><div class="avatar none">${ICONS.user}</div>
      <div class="account-info"><div class="account-line1">${plugin(s.version)}</div><span class="account-shared">${s.login.checked ? t('panel.account.none') : html`<span class="spinner"></span>`}</span></div>
      <div class="account-actions">${s.login.checked && html`<button type="button" class="btn btn-soft btn-xs" data-act="login">${t('ui.signIn')}</button>`}${issues}</div></header>`
  return html`<header class="account-bar" data-key="account"><div class="avatar" data-tip="${w.name}${w.org && ` · ${w.org}`}">${[...w.name].at(-1)}<span class="avatar-dot"></span></div>
      <div class="account-info"><div class="account-line1"><span class="account-name">${w.name}</span><span class="account-org">${w.org}</span></div>${plugin(s.version)}</div>
      <div class="account-actions">${issues}<button type="button" class="icon-btn" data-act="menu" aria-label="${t('panel.account.manage')}" data-tip="${t('panel.account.manage')}">${ICONS.more}</button></div>
      ${ui.menu && html`<div class="popover-menu open" data-key="menu"><div class="popover-meta"><span class="dot dot-ok"></span><span>${t('panel.account.shared', { mode: modeName(modeOf(s).mode) })}</span></div>
        <button type="button" class="menu-item" data-act="login">${ICONS.plus}<span>${t('ui.addCompany')}</span></button>
        ${ui.menu === 'ask' ? html`<div class="menu-confirm" role="alert"><span>${leaveAsk(s, '')}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="menu" data-v="open">${t('ui.cancel')}</button><button type="button" class="btn btn-danger btn-xs" data-act="login-out">${t('ui.confirmLeave')}</button></div></div>`
          : html`<button type="button" class="menu-item danger" data-act="menu" data-v="ask">${ICONS.logout}<span>${t('ui.signOut')}</span></button>`}</div>`}</header>`
}
/** 登录着几家：一家一行，哪家默认、哪家停了，不用点开就看得到。 @param {State} s @param {Ui} ui @param {unknown} issues */
const companies = (s, ui, issues) => html`<section class="org-stack" aria-label="${t('ui.companies')}" data-key="account">
    <div class="org-stack-head"><span class="org-stack-title">${plugin(s.version)}<span class="count-pill tabular">${t('panel.orgs.count', { n: s.companies.length })}</span><button type="button" class="help-chip" data-tip="${t('panel.orgs.help')}">i</button></span>
      <div class="org-stack-actions"><button type="button" class="org-add-btn" data-act="login" aria-label="${t('panel.orgs.add')}" data-tip="${t('panel.orgs.addTip')}">${ICONS.plus}<span class="org-add-label">${t('panel.orgs.add')}</span></button>${issues}</div></div>
    <div class="org-list">${s.companies.map((c) => company(s, c, ui))}</div></section>`
/** 一家一行。停着的写明原因，按钮跟着原因走：登录没了才是重新登录，监听起不来是重试。 @param {State} s @param {Company} c @param {Ui} ui */
function company(s, c, ui) {
  const out = c.expired, down = c.state === 'stopped', open = ui.menu && ui.of === c.key, dot = out ? 'dot-danger' : down ? 'dot-warn' : 'dot-ok'
  const what = out ? t('panel.org.tipExpired') : down ? t('panel.org.tipStopped') : [t('panel.org.connected'), c.current && t('panel.org.isDefault'), s.mode !== 'off' && !c.watch ? t('ui.noReminders') : c.state === 'on' && c.why].filter(Boolean).join(' · ')
  const tip = t('panel.org.tip', { org: c.org, name: c.name, what })
  return html`<div class="org-row ${out ? 'is-issue' : down ? 'is-warn' : ''}" data-key="${c.key}"><div class="org-row-top">
      <div class="org-row-main"><span class="dot ${dot}" data-tip="${tip}"></span><span class="org-name" data-tip="${tip}">${c.org}</span>${c.current && html`<span class="default-tag" data-tip="${t('ui.defaultTip')}">${t('ui.default')}</span>`}${c.quiet && c.watch && !down && html`<button type="button" class="quiet-tag" data-act="join" data-tip="${quietTip(c)}">${t('ui.remindOnly')}</button>`}</div>
      <button type="button" class="icon-btn" data-act="menu" data-id="${c.key}" aria-label="${t('panel.org.manage', { org: c.org })}" data-tip="${t('panel.org.manage', { org: c.org })}">${ICONS.more}</button></div>
    ${down && html`<div class="org-issue-bar"><div class="org-issue-text"><span class="org-inline-status ${out ? 'danger' : 'warn'}">${out ? t('ui.expired') : t('panel.org.stopped')}</span>${!out && c.why && html`<span class="org-why">${c.why}</span>`}</div>${out ? html`<button type="button" class="btn btn-primary btn-xs" data-act="relogin" data-org="${c.org}">${t('ui.relogin')}</button>` : c.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="company-retry" data-id="${c.key}">${t('ui.retry')}</button>` : ''}</div>`}
    ${open && html`<div class="popover-menu open" data-key="menu"><div class="popover-meta"><span class="dot ${dot}"></span><span>${c.name} · ${c.org}</span></div>
      ${!c.current && html`<button type="button" class="menu-item" data-act="prefer" data-id="${c.key}">${ICONS.star}<span>${t('ui.makeDefault')}</span></button>`}
      ${ui.menu === 'ask' ? html`<div class="menu-confirm" role="alert"><span>${leaveAsk(s, c.key)}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="menu" data-id="${c.key}" data-v="open">${t('ui.cancel')}</button><button type="button" class="btn btn-danger btn-xs" data-act="login-out" data-id="${c.key}">${t('ui.confirmLeave')}</button></div></div>`
        : html`<button type="button" class="menu-item danger" data-act="menu" data-id="${c.key}" data-v="ask">${ICONS.logout}<span>${t('ui.leaveThis')}</span></button>`}</div>`}</div>`
}
/** @param {Scan} c @param {string} version @returns {(key: string, body: unknown) => ReturnType<typeof html>} */
const staged = (c, version) => (key, body) => html`
  <div class="sub-header" data-key="head"><button type="button" class="back-btn" data-act="back">${ICONS.back}<span>${t('ui.back')}</span></button><span class="sub-title">${t('panel.connect.title', { bot: c.botName })}</span>${plugin(version)}</div>
  <div class="center-stage view-enter" data-key="${key}"><div class="center-card">${body}</div></div>`
/** @param {NonNullable<Scan['qr']>} q */
const picture = (q) => html`<svg class="qr-svg" viewBox="0 0 ${q.size} ${q.size}" fill="var(--qr-fg)" shape-rendering="crispEdges" aria-label="${t('ui.qrLabel')}"><path d="${q.path}"/></svg>`
/** @param {Scan} c @param {boolean} old */
const qr = (c, old) => c.qr && !old
  ? html`<button type="button" class="qr-wrap" data-act="scan-open" data-tip="${t('ui.qrTip')}" aria-label="${t('ui.openInBrowser')}">${picture(c.qr)}</button>`
  : html`<div class="qr-wrap ${old && 'is-dimmed'}">${c.qr && picture(c.qr)}<div class="qr-overlay">${old ? html`<button type="button" class="btn btn-primary btn-sm" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>${t('ui.newCodeLong')}</span></button>` : html`<span class="spinner"></span>`}</div></div>`
/** 连机器人的每一步。 @param {Scan} c @param {BotRow} r @param {number} now @param {string} version */
function connect(c, r, now, version) {
  const stage = staged(c, version)
  const trouble = c.message && html`<p class="stage-sub warn" role="status">${c.message}</p>`
  if (c.status === 'STARTING' || c.status === 'WAITING') return stage(`qr${c.n}`, html`
    <h1 class="stage-title">${t('panel.connect.scan.title')}</h1>
    <p class="stage-sub"><span>${t('panel.connect.scan.sub')}</span><button class="help-chip" type="button" data-tip="${t('panel.connect.scan.help')}">?</button></p>
    ${qr(c, false)}
    ${c.qr && html`<div class="qr-meta"><span class="countdown-pill tabular">${t('ui.validFor', { left: left(c.expiresAt, now) })}</span><button type="button" class="btn btn-ghost btn-xs" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>${t('ui.newCode')}</span></button></div>`}
    ${trouble}`)
  if (c.status === 'EXPIRED') return stage('expired', html`<h1 class="stage-title">${t('panel.connect.expired.title')}</h1><p class="stage-sub">${t('panel.connect.expired.sub')}</p>${qr(c, true)}`)
  if (c.status === 'SCANNED' || c.status === 'SELECTING') return stage('pick', html`
    <div class="brand-emblem">${ICONS.phone}</div><h1 class="stage-title">${t('panel.connect.pick.title')}</h1><p class="stage-sub">${t('panel.connect.pick.sub')}</p>${trouble}`)
  if (c.status === 'CREATING' || c.status === 'PUBLISHING') return stage('make', html`
    <div class="brand-emblem"><span class="spinner"></span></div><h1 class="stage-title">${c.status === 'CREATING' ? t('panel.connect.creating') : t('panel.connect.publishing')}</h1>${trouble}`)
  if (c.status === 'APPROVING') return stage('approve', html`
    <div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">${t('panel.connect.approving.title')}</h1><p class="stage-sub">${t('panel.connect.approving.sub')}</p>
    <div class="meta-strip tabular"><span>${t('panel.until', { clock: clock(c.expiresAt) })}</span><span class="meta-strip-sep"></span><span>${t('panel.connect.approving.keeps')}</span></div>${trouble}
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="back">${t('panel.connect.approving.back')}</button><button type="button" class="btn btn-ghost" data-act="cancel">${t('panel.stopWaiting')}</button></div>`)
  if (c.status === 'SUCCESS' && r.connection) return stage('done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">${t('panel.connect.done.title')}</h1>
    <div class="bridge-visual"><div class="bridge-node"><span class="bridge-node-name">${r.botName}</span><span class="bridge-node-role">${t('panel.connect.done.bot')}</span></div><div class="bridge-line"><span class="bridge-line-dot">${ICONS.check}</span></div><div class="bridge-node"><span class="bridge-node-name">${r.connection.robotName}</span><span class="bridge-node-role">${t('panel.connect.done.robot')}</span></div></div>
    <p class="stage-sub">${t('panel.connect.done.sub')}</p>
    ${c.note && html`<p class="stage-sub warn" role="status">${c.note}</p>`}
    <div class="action-row">${r.connection.named && html`<button type="button" class="btn btn-soft btn-sm" data-act="copy" data-text="${forColleague(r.connection.robotName)}">${ICONS.share}<span>${t('ui.copyForColleague')}</span></button>`}<button type="button" class="btn btn-secondary btn-sm" data-act="copy" data-text="${r.connection.robotId}" data-tip="${t('panel.connect.done.idTip', { id: r.connection.robotId })}">${ICONS.copy}<span>${t('ui.copyId')}</span></button></div>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="cancel">${t('panel.connect.done.ok')}</button></div>`)
  return stage('failed', html`
    <div class="brand-emblem danger">${ICONS.alertLg}</div><h1 class="stage-title">${t('panel.notConnected')}</h1><p class="stage-sub wide">${c.message}</p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="connect" data-id="${c.botId}">${t('ui.rescan')}</button><button type="button" class="btn btn-secondary" data-act="cancel">${t('ui.back')}</button></div>`)
}
/** 停在圆点上看到的：通了多久、上次什么时候收到、有没有在等的。 @param {BotRow} r @param {number} now */
function dotTip(r, now) {
  const c = r.connection, live = c?.live; if (!c) return t('panel.dot.none')
  const lasting = live ? lasted((now - live.since) / 1000) : '', what = c.health.tone === 'success' && live ? (live.lastAt ? t('panel.dot.live', { lasting, ago: ago(live.lastAt, now) }) : t('panel.dot.liveNever', { lasting })) : c.health.detail
  return live?.waiting ? t('panel.dot.waiting', { what, n: live.waiting }) : what
}
/** 一个 bot 一行。 @param {State} s @param {BotRow} r @param {Ui} ui @param {boolean} blocked @param {number} now */
function row(s, r, ui, blocked, now) {
  const c = r.connection, h = c?.health, scan = s.scan?.botId === r.botId && s.scan.status !== 'SUCCESS' ? s.scan : null, fresh = !!r.foundAt && now - r.foundAt < 60000, key = c?.id ?? r.botId
  const chip = scan ? html`<button type="button" class="status-chip ${['ERROR', 'FAIL', 'EXPIRED'].includes(scan.status) ? 'danger' : 'accent'}" data-act="resume" data-id="${r.botId}"><span>${scan.status === 'APPROVING' ? t('panel.row.approving') : ['ERROR', 'FAIL', 'EXPIRED'].includes(scan.status) ? t('panel.notConnected') : t('panel.row.connecting')}</span></button>`
    : h && h.tone !== 'success' ? html`<button type="button" class="status-chip ${h.tone === 'danger' ? 'danger' : 'warn'}" data-act="toggle" data-id="${key}">${ICONS.alert}<span>${h.word}</span></button>` : ''
  const link = (/** @type {string} */ text) => html`<button type="button" class="btn btn-primary btn-xs" data-act="connect" data-id="${r.botId}" ${blocked && 'disabled'}>${text}</button>`
  const settings = html`<button type="button" class="btn btn-ghost btn-xs" data-act="web" data-bot="${c?.id}" data-tip="${t('panel.row.settingsTip')}">${ICONS.sliders}<span>${t('ui.settings')}</span></button>`
  if (!c) return html`
    <div class="bot-row ${fresh && 'is-new'}" data-key="${key}"><div class="bot-top">
      <div class="bot-identity"><span class="dot ${scan ? 'dot-warn dot-pulse' : 'dot-idle'}" data-tip="${dotTip(r, now)}"></span><span class="bot-name">${r.botName}</span>${fresh && html`<span class="new-badge">${t('panel.row.new')}</span>`}</div>
      ${chip || link(t('ui.connect'))}</div>
      ${scan?.status === 'APPROVING' && html`<div class="bot-bottom"><span class="row-note tabular">${t('panel.until', { clock: clock(scan.expiresAt) })}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="cancel">${t('panel.stopWaiting')}</button></div></div>`}</div>`
  const dot = h?.tone === 'success' ? 'dot-ok' : h?.tone === 'danger' ? 'dot-danger' : 'dot-warn dot-pulse'
  return html`
    <div class="bot-row" data-key="${key}"><div class="bot-top">
      <div class="bot-identity"><span class="dot ${dot}" data-tip="${dotTip(r, now)}"></span><div class="bot-pair"><span class="bot-name">${r.botName}</span><span class="bot-link-arrow">${ICONS.arrowRight}</span><span class="robot-name">${c.robotName}</span></div></div>
      ${chip}</div>
      ${h && h.tone !== 'success' && ui.open === key && html`<div class="row-alert-strip open"><span>${h.how ? t('panel.row.detailHow', { detail: h.detail, how: h.how }) : h.detail}</span>${h.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="retry">${t('ui.retryNow')}</button>` : h.act === 'settings' ? settings : ''}</div>`}
      ${s.scan?.botId === r.botId && s.scan.status === 'SUCCESS' && s.scan.note && html`<div class="row-alert-strip open"><span>${s.scan.note}</span><button type="button" class="btn btn-secondary btn-xs" data-act="cancel">${t('panel.row.ok')}</button></div>`}
      <div class="bot-bottom">
        <div class="copy-group">${c.named && html`<button type="button" class="copy-chip primary-chip" data-act="copy" data-text="${forColleague(c.robotName)}" data-tip="${t('panel.row.copyTip')}">${ICONS.share}<span>${t('ui.copyForColleague')}</span></button>`}${c.robotId && html`<button type="button" class="copy-chip" data-act="copy" data-text="${c.robotId}" data-tip="${t('ui.copyIdTip', { id: c.robotId })}">${ICONS.copy}<span>${t('ui.copyId')}</span></button>`}</div>
        <div class="row-actions">${ui.asking === key ? html`<button type="button" class="btn btn-danger btn-xs" data-act="cut" data-id="${c.id}" data-tip="${t('panel.row.cutTip')}">${t('panel.row.cutSure')}</button><button type="button" class="btn btn-ghost btn-xs" data-act="ask-cut" data-id="">${t('ui.cancel')}</button>`
          : html`${r.gone ? '' : h?.act === 'reconnect' ? link(t('ui.reconnect')) : settings}<button type="button" class="btn btn-danger-ghost btn-xs" data-act="ask-cut" data-id="${key}">${t('panel.row.cut')}</button>`}</div>
      </div></div>`
}
/** 开模式的地方要不要说技能没装。 @param {State} s */
const lacks = (s) => !s.ai.on && modeOf(s).at !== 'login' && modeOf(s).bots.length > 0
/** 顶上一行轻提示，一次只有一条，关掉以后不再出现。 @param {State} s */
function hint(s) {
  const [text, go, shut] = !s.checkedAt ? [] : !s.ai.asked ? [t('panel.hint.ai'), t('panel.hint.aiGo'), 'ai-no'] : s.tool.ask ? [t('panel.hint.tool'), t('panel.hint.toolGo'), 'tool-keep'] : []
  return text && html`<div class="hint-strip" data-key="hint-${shut}"><span>${text}</span><button type="button" class="btn btn-ghost btn-xs" data-act="web" data-tab="preferences">${go}</button><button type="button" class="icon-btn small" data-act="${shut}" aria-label="${t('panel.hint.dismiss')}" data-tip="${t('panel.hint.dismiss')}">${ICONS.close}</button></div>`
}
/** @param {State} s @param {Ui} ui @param {number} now */
function list(s, ui, now) {
  const open = s.issues.filter((i) => !i.endAt), blocked = !s.checkedAt || !s.canKeep || s.problems.some((p) => p.blocks), count = s.rows.filter((r) => !r.gone).length
  const act = (/** @type {typeof open[number]} */ i) => i.act === 'reconnect' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="connect" data-id="${i.botId}" ${blocked && 'disabled'}>${t('ui.reconnect')}</button>` : i.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="retry">${t('ui.retry')}</button>` : i.act === 'settings' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-bot="${i.id}">${t('ui.settings')}</button>` : i.act === 'events' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-tab="events">${t('ui.settings')}</button>` : i.act === 'login' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="login">${t('ui.signIn')}</button>` : ''
  return html`
    ${account(s, ui, open.length > 0 && html`<button type="button" class="issue-pill ${ui.drawer && 'open'}" data-act="drawer" data-tip="${t('panel.drawer.tip')}">${ICONS.alert}<span class="tabular">${open.length}</span></button>`)}
    ${open.length > 0 && ui.drawer && html`<div class="issue-drawer-wrap open" data-key="drawer"><section class="issue-drawer" aria-label="${t('panel.drawer.label')}"><div class="issue-drawer-head"><span>${t('panel.drawer.count', { n: open.length })}</span><button type="button" class="icon-btn small" data-act="drawer" aria-label="${t('ui.close')}" data-tip="${t('ui.close')}">${ICONS.close}</button></div>
      ${open.map((i) => html`<div class="issue-item" data-key="${i.key}"><div class="issue-item-main"><div class="issue-item-title"><span class="dot ${i.level === 'danger' ? 'dot-danger' : 'dot-warn'}"></span><span>${i.source}</span></div><span class="issue-item-desc">${i.msg}</span></div>${act(i)}</div>`)}</section></div>`}
    ${strip(s)}${!(ui.modes && lacks(s)) && hint(s)}
    <div class="panel-main" data-key="main"><div class="panel-scroll" data-key="list"><div class="panel-inner">
      <div class="section-head"><div class="section-head-left"><span class="section-title">${t('panel.list.title')}</span><span class="count-pill tabular">${count}</span><button class="help-chip" type="button" data-tip="${t('panel.list.help')}">i</button></div></div>
      <div class="bot-list">${s.rows.map((r) => row(s, r, ui, blocked, now))}</div>
      ${!s.rows.length && html`<div class="empty">${s.checkedAt ? s.problems.some((p) => p.id === 'bots') ? '' : t('panel.list.empty') : html`<span class="spinner"></span>`}</div>`}</div></div>${ui.modes && modes(s, ui)}</div>
    <footer class="panel-footer" data-key="foot">${capsule(s, ui)}
      <button type="button" class="footer-link" data-act="web"><span class="more-long">${t('panel.list.more')}</span><span class="more-short">${t('panel.list.moreShort')}</span>${ICONS.external}</button></footer>`
}
// ---------- 个人事件的三种模式 ----------
/** 全自动开着时一直在的那一条。停了就如实说停了。 @param {State} s */
function strip(s) {
  const m = modeOf(s); if (m.mode !== 'auto' || (m.at !== 'auto' && m.at !== 'stop')) return ''
  const stop = m.at === 'stop', name = html`<span class="auto-bot"> · ${m.name}</span>`, what = stopped(m)
  return html`<div class="auto-strip ${stop && 'is-danger'}" role="status" data-key="auto-${m.at}"><div class="auto-left" data-tip="${stop ? (m.none ? what : m.auth ? t('panel.strip.tipAuth', { what }) : t('panel.strip.tipSwap', { what })) : t('panel.strip.tipRunning', { name: m.name })}"><span class="dot ${stop ? 'dot-danger' : 'dot-warn dot-pulse'}"></span><span class="auto-text">${stop ? t('panel.strip.paused') : t('panel.strip.running')}${name}</span></div>
      ${stop ? html`<button type="button" class="btn btn-xs auto-btn" data-act="modes" data-v="open" data-tip="${m.none || m.auth ? t('panel.modes.why') : t('panel.strip.fixTip')}">${t('panel.strip.fix')}</button>` : html`<button type="button" class="btn btn-xs auto-btn" data-act="mode" data-v="copilot" data-tip="${t('panel.strip.backTip')}">${t('panel.strip.back')}</button>`}</div>`
}
/** 底栏上的胶囊：现在是哪一种，点开能换。每一种都是整句，不拿模式的名字去拼。 @param {State} s @param {Ui} ui */
function capsule(s, ui) {
  const m = modeOf(s), auto = m.mode === 'auto', n = m.failed, name = m.name, what = stopped(m)
  const [cls, dot, long, short, tip] = m.at === 'choose' ? ['is-warn', 'dot-warn dot-pulse', t('panel.capsule.choose'), t('panel.capsule.chooseShort'), t('panel.capsule.chooseTip')]
    : m.at === 'stop' ? ['is-danger', 'dot-danger', m.none ? t('panel.capsule.autoFailed', { n: m.bad }) : m.auth ? (m.halt?.why === 'auth' ? t('panel.capsule.pausedAuth') : t('panel.strip.paused')) : auto ? t('panel.capsule.pausedAuto') : t('panel.capsule.pausedCopilot'), t('panel.capsule.pausedShort'), m.none || m.auth ? what : t('panel.capsule.pausedTip', { what })]
      : (m.at === 'copilot' || m.at === 'auto') && n ? ['is-danger', 'dot-danger', auto ? t('panel.capsule.autoFailed', { n }) : t('panel.capsule.copilotFailed', { n }), auto ? t('panel.capsule.autoFailedShort', { n }) : t('panel.capsule.copilotFailedShort', { n }), auto ? t('panel.capsule.autoFailedTip', { name, n }) : t('panel.capsule.copilotFailedTip', { name, n })]
        : m.at === 'auto' ? ['is-auto', 'dot-warn dot-pulse', t('panel.capsule.auto', { name }), modeName('auto'), t('panel.capsule.autoTip', { name })]
          : m.at === 'copilot' ? ['', 'dot-ok', t('panel.capsule.copilot', { name }), modeName('copilot'), t('panel.capsule.copilotTip', { name })] : ['', 'dot-idle', t('panel.capsule.off'), modeName('off'), t('panel.capsule.offTip')]
  return html`<button type="button" class="mode-trigger ${cls} ${ui.modes && 'open'}" id="modes" data-act="modes" aria-expanded="${String(ui.modes)}" aria-controls="mode-pop" ${!ui.modes && html`data-tip="${tip}"`}><span class="dot ${dot}"></span><span class="mode-label mode-long">${long}</span><span class="mode-label mode-short">${short}</span><span class="mode-arrow ${ui.modes && 'down'}">${ICONS.chevronUp}</span></button>`
}
/** @param {BotRow[]} bots @param {string} at */
const options = (bots, at) => bots.map((r) => html`<option value="${r.botId}" ${r.botId === at && 'selected'}>${r.botName}</option>`)
/** 向上展开的轻面板：标题和底行固定，中间能滚。 @param {State} s @param {Ui} ui */
function modes(s, ui) {
  const m = modeOf(s, ui.pick), on = m.at === 'copilot' || m.at === 'auto', no = m.at === 'login' || !m.bots.length, name = m.bots.find((r) => r.botId === m.pick)?.botName ?? ''
  const pick = (/** @type {string} */ label, /** @type {BotRow[]} */ bots) => html`<select class="pop-select" data-in="pick" aria-label="${label}">${options(bots, m.pick)}</select>`
  const failed = m.bad > 0 && (on ? m.failed : m.none ? m.bad : 0), more = failed ? html`<div class="pop-alert danger" data-key="failed"><span>${t('panel.modes.failed', { n: failed })}</span><div class="pop-end">${m.none && html`<button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">${t('ui.toSilent')}</button>`}<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-tab="events"><span>${t('panel.modes.why')}</span>${ICONS.external}</button></div></div>` : ''
  const extra = m.at === 'login' ? html`<div class="pop-alert warn" data-key="login"><span>${t('ui.signInFirst')}</span><div class="pop-end"><button type="button" class="btn btn-primary btn-xs" data-act="login">${t('ui.signIn')}</button></div></div>`
    : !m.bots.length ? html`<div class="pop-alert warn" data-key="none"><span>${t('panel.modes.noBot')}</span></div>`
      : ui.sure ? html`<div class="pop-alert warn" role="alert" data-key="sure"><strong>${t('panel.modes.sure.title')}</strong><span>${t('panel.modes.sure.text', { name })}</span><div class="pop-line"><span class="pop-label">${t('panel.modes.sure.to')}</span>${pick(t('panel.modes.sure.pick'), m.bots)}</div>
        <label class="pop-check"><input type="checkbox" data-in="ack"><span>${t('panel.modes.sure.ack')}</span></label><div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="unsure">${t('ui.cancel')}</button><button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="auto" data-bot="${m.pick}" ${!ui.ack && 'disabled'}>${t('panel.modes.sure.yes')}</button></div></div>`
        : m.at === 'choose' ? html`<div class="pop-alert warn" data-key="choose"><span>${t('panel.modes.choose', { n: m.halt?.n })}</span><div class="pop-line">${pick(t('ui.pickBot'), m.bots)}<button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="copilot" data-bot="${m.pick}">${t('panel.modes.chooseGo')}</button></div></div>`
          : m.auth ? html`<div class="pop-alert danger" data-key="auth"><span>${t('panel.modes.authNote', { what: stopped(m) })}</span><div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">${t('ui.toSilent')}</button><button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="auto" data-bot="${s.modeBot?.id ?? ''}">${t('ui.retry')}</button></div></div>`
          : m.at === 'stop' && !m.none ? html`<div class="pop-alert danger" data-key="stop"><span>${t('panel.modes.stopNote', { what: stopped(m) })}</span>${m.others.length > 0 && html`<div class="pop-line">${pick(t('ui.pickOther'), m.others)}<button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="${m.mode}" data-bot="${m.pick}">${t('panel.modes.resume')}</button></div>`}<div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">${t('ui.toSilent')}</button></div></div>`
            : on || m.none ? html`<div class="pop-row" data-key="bot"><span class="pop-label">${t('ui.toBot')}</span><select class="pop-select" data-in="swap" aria-label="${t('panel.modes.swap')}">${options(m.bots, s.modeBot?.id ?? '')}</select></div>${more}` : ''
  return html`<div class="mode-pop" id="mode-pop" role="dialog" aria-label="${t('ui.modesLabel')}" data-key="modes"><div class="mode-pop-head"><span class="mode-pop-title">${t('ui.modesLabel')}</span><button type="button" class="icon-btn small" data-act="modes" aria-label="${t('ui.close')}" data-tip="${t('ui.close')}">${ICONS.close}</button></div>
      <div class="mode-pop-scroll"><div class="mode-opts" role="radiogroup" aria-label="${t('ui.modesLabel')}">${MODES().map(([id, title, scene, desc]) => { const cur = m.at !== 'choose' && m.mode === id && !(id === 'auto' && ui.sure), dis = id !== 'off' && no; return html`<button type="button" class="mode-opt ${cur && (id === 'auto' ? 'active-auto' : 'active')}" role="radio" aria-checked="${String(cur)}" data-act="${id === 'auto' ? 'sure' : 'mode'}" data-v="${id}" data-bot="${id === 'off' ? '' : m.pick}" ${dis && 'disabled'}><span class="mode-opt-main"><span class="mode-opt-name"><span>${title}</span><span class="mode-opt-scene">${scene}</span></span><span class="mode-opt-desc">${desc}</span></span>${cur && html`<span class="mode-opt-mark">${ICONS.check}</span>`}</button>` })}</div>${extra}${lacks(s) && html`<div class="pop-row pop-need" data-key="skill"><span class="pop-label">${needSkill()}</span><button type="button" class="btn btn-secondary btn-xs" data-act="ai-yes">${t('ui.install')}</button></div>`}</div>
      <div class="pop-foot"><span class="pop-foot-hint">${t('panel.modes.foot')}</span><button type="button" class="btn btn-ghost btn-xs" data-act="web" data-tab="events"><span>${t('panel.modes.details')}</span>${ICONS.external}</button></div></div>`
}
