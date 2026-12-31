// 面板长什么样：给它现在的情况，返回网页代码。不碰页面，也不联网。
import { ago, clock, forColleague, html, ICONS, lasted, leaveAsk, left, modeOf, MODES, NEED_SKILL, quietTip, several, stopped, versionOf } from './common.js'
/** @import { BotRow, Company, Scan, State } from '../protocol' */
/** 只在这一次打开里有用的：异常展开没有、哪一行展开着、哪一行在问要不要断开、账号菜单（ask 是在问要不要退出）；modes 是切模式的轻面板开着，sure 是在问要不要开全自动，ack 是勾了没有，pick 是下拉框里选的 bot；of 是菜单开在哪一家上，redo 是正在重新登录的那一家的名字。 @typedef {{ modes: boolean; sure: boolean; ack: boolean; pick: string; drawer: boolean; open: string; asking: string; busy: string; menu: '' | 'open' | 'ask'; of: string; redo: string }} Ui */
/** 插件名和版本号，面板每一屏的顶上都有。 @param {string} v */
const plugin = (v) => html`<span class="plugin-id"><span class="plugin-name">钉钉</span>${versionOf(v)}</span>`
/** 还没拿到后台给的情况：why 空的是正在等，不空是后台没有回应。版本号由面板自己从装着的清单里读。 @param {string} version @param {string} why */
export const bare = (version, why) => html`<header class="sub-header" data-key="head">${plugin(version)}</header><div class="center-stage" data-key="bare"><div class="center-card">${why ? html`<h1 class="stage-title">插件后台没有回应</h1><p class="stage-sub">${why}</p>` : html`<span class="spinner"></span>`}</div></div>`
/** @param {State} s @param {Ui} ui */
export function panel(s, ui, now = Date.now()) {
  const v = s.view, r = v.at === 'connect' ? s.rows.find((x) => x.botId === v.botId) : undefined, c = r && s.scan?.botId === r.botId ? s.scan : null
  return v.at === 'login' ? login(s, now, ui.redo) : r && c ? connect(c, r, now, s.version) : list(s, ui, now)
}
/** 登录的每一步。登录只是给 bot 用钉钉的，不登录也能连机器人，所以每一屏都回得去。 @param {State} s @param {number} now @param {string} redo */
function login(s, now, redo) {
  const l = s.login, c = l.step, at = c?.status ?? 'ENV', shared = '登录一次，本机 bot 共用'
  const page = (/** @type {string} */ key, /** @type {unknown} */ body) => html`<div class="sub-header" data-key="head">${at !== 'SUCCESS' && html`<button type="button" class="back-btn" data-act="login-close">${ICONS.back}<span>返回</span></button>`}${plugin(s.version)}</div><div class="center-stage view-enter" data-key="login-${key}"><div class="center-card">${body}</div></div>`
  const again = (/** @type {string} */ text, icon = true) => html`<div class="action-row"><button type="button" class="btn btn-primary" data-act="${c?.web ? 'login-web' : 'login'}">${icon && ICONS.refresh}<span>${text}</span></button></div>`
  if (at === 'ASK' && c?.tool) return page('ask', html`<div class="brand-emblem small">${ICONS.brand}</div><h1 class="stage-title">要下载 dws 吗？</h1><p class="stage-sub">登录钉钉要用这个钉钉官方工具，这台电脑上还没有</p>
      <dl class="get-card"><div><dt>版本</dt><dd class="tabular">${c.tool.version}</dd></div><div><dt>大小</dt><dd class="tabular">约 ${c.tool.mb} MB</dd></div><div><dt>来源</dt><dd>${c.tool.from}</dd></div><div><dt>放到</dt><dd>${c.tool.place}</dd></div></dl>
      <div class="action-row"><button type="button" class="btn btn-primary" data-act="get" data-v="${c.web ? 'web' : ''}">下载</button><button type="button" class="btn btn-secondary" data-act="login-close">先不下载</button></div>`)
  if (at === 'ENV' || at === 'TOOL' || at === 'CODE') {
    const now = ['ENV', 'TOOL', 'CODE'].indexOf(at)
    return page('prep', html`<div class="brand-emblem">${ICONS.brand}</div><h1 class="stage-title">连接钉钉</h1><p class="stage-sub">${shared}</p>
      <div class="prep-card"><div class="progress-track"><div class="progress-fill at-${now}"></div></div><div class="prep-steps">${['检查本机环境', '准备登录工具', '生成登录二维码'].map((t, i) => html`<div class="prep-step ${i < now ? 'done' : i === now ? 'active' : ''}">${i < now ? html`<span class="ok-mark">${ICONS.check}</span>` : i === now ? html`<span class="spinner"></span>` : html`<span class="prep-dot">·</span>`}<span>${t}</span></div>`)}</div></div>`)
  }
  if (c && (at === 'WAITING' || at === 'EXPIRED')) return page(at + c.n, html`
    <div class="brand-emblem small">${ICONS.brand}</div><h1 class="stage-title">${!l.all.length ? '扫码登录钉钉' : redo ? `重新登录「${redo}」` : '登录另一家公司'}</h1>
    ${at === 'EXPIRED' ? html`<p class="stage-sub">二维码已失效</p><div class="qr-wrap is-dimmed">${c.qr && picture(c.qr)}<div class="qr-overlay"><button type="button" class="btn btn-primary btn-sm" data-act="login">${ICONS.refresh}<span>换一个新的码</span></button></div></div>`
      : html`<p class="stage-sub ${l.all.length > 0 && 'wide'}"><span>${!l.all.length ? '用手机钉钉扫一扫' : redo ? '扫码重新登录这家公司，别家公司不受影响' : '用手机钉钉扫码并选你要加的公司，已登录的公司不会退出'}</span>${!l.all.length && html`<button class="help-chip" type="button" data-tip="打开手机钉钉 → 右上角「+」→「扫一扫」">?</button>`}</p>
        <button type="button" class="qr-wrap" data-act="login-open" data-tip="扫不出来？点一下用浏览器打开" aria-label="用浏览器打开">${c.qr && picture(c.qr)}</button>
        <div class="qr-meta"><span class="countdown-pill tabular">有效期 ${left(c.expiresAt, now)}</span><button type="button" class="btn btn-ghost btn-xs" data-act="login">${ICONS.refresh}<span>换一个码</span></button></div>
        ${c.message ? html`<p class="stage-sub warn" role="status">${c.message}</p>` : html`<span class="scope-tag">${shared}</span>`}`}`)
  const done = c?.who ?? l.who
  if (at === 'SUCCESS' && done) return page('done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">登录成功</h1>
    <div class="meta-strip"><strong class="strong">${done.name}</strong>${done.org && html`<span class="meta-strip-sep"></span><span>${done.org}</span>`}</div><span class="scope-tag">本机所有 bot 均可使用</span>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login-close">进入面板</button></div>`)
  if (at === 'OFFLINE') return page('offline', html`<div class="brand-emblem warn">${ICONS.wifiOff}</div><h1 class="stage-title">连不上网络</h1><p class="stage-sub">请检查这台电脑的网络连接</p>${again('重试')}`)
  const qrInstead = (kind = 'btn-ghost') => html`<button type="button" class="btn ${kind}" data-act="login">改用二维码</button>`, waiting = (/** @type {string} */ text) => html`<div class="meta-strip"><span class="spinner"></span><span>${text}</span></div>`, reopen = (/** @type {string} */ text) => html`<button type="button" class="btn btn-secondary" data-act="login-open">${ICONS.external}<span>${text}</span></button>`
  if (at === 'DENIED' || at === 'LIMITED') return page('denied', html`<div class="brand-emblem danger small">${ICONS.lock}</div><h1 class="stage-title">钉钉没让登录</h1>
    <blockquote class="quote"><span>钉钉说</span>${c?.message}</blockquote>
    <p class="stage-sub wide"><span>可能选错了公司，或这家${at === 'LIMITED' ? '没有给你开通' : '还没开通'}${c?.admin && html`（管理员：<strong class="strong">${c.admin}</strong>）`}。</span></p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login-web" data-tip="浏览器里可以重选公司，也能当场申请开通">在浏览器里登录</button><button type="button" class="btn btn-secondary" data-act="login">重新扫码</button></div>
    <button type="button" class="quiet-action" data-act="copy" data-text="请帮我在钉钉管理后台开通『CLI 数据访问权限』，谢谢！">${ICONS.copy}<span>复制给管理员的话</span></button>`)
  if (at === 'BROWSER') return page('web', html`<div class="brand-emblem">${ICONS.browser}</div><h1 class="stage-title">在浏览器里登录</h1><p class="stage-sub">登录时可以选公司</p>${waiting('等待浏览器完成确认…')}<div class="action-row">${reopen('重新打开')}${qrInstead()}</div>`)
  if (at === 'UNOPENED') return page('unopened', html`<div class="brand-emblem warn">${ICONS.link}</div><h1 class="stage-title">浏览器没打开</h1><p class="stage-sub wide">复制网址，在这台电脑的浏览器里打开</p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="copy" data-text="${c?.link}">${ICONS.copy}<span>复制网址</span></button>${qrInstead('btn-secondary')}</div>`)
  if (at === 'APPLY') return page('apply', html`<div class="brand-emblem warn">${ICONS.building}</div><h1 class="stage-title">这家公司还没开通</h1><p class="stage-sub wide">在浏览器里可以向管理员申请，也可以换一家公司</p>${waiting('等待浏览器操作…')}<div class="action-row">${reopen('回到浏览器')}${qrInstead()}</div>`)
  if (at === 'APPROVING') return page('approving', html`<div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">等管理员批准</h1><p class="stage-sub wide">批了会自动登录；不用干等，批了再来登录也行</p>${waiting('已发申请，等待审批…')}<div class="action-row"><button type="button" class="btn btn-ghost btn-sm" data-act="login-close">先取消</button></div>`)
  if (at === 'UNAPPROVED') return page('unapproved', html`<div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">管理员还没批</h1><p class="stage-sub">批了以后，再来登录一次</p><div class="action-row"><button type="button" class="btn btn-primary" data-act="login-web">重新登录</button>${qrInstead('btn-secondary')}</div>`)
  return page('failed', html`<div class="brand-emblem danger">${ICONS.alertLg}</div><h1 class="stage-title">没连上</h1><p class="stage-sub wide">${c?.message}</p>${again('重试')}`)
}
/** 顶上那一条：登录着的是谁。 @param {State} s @param {Ui} ui @param {unknown} issues */
function account(s, ui, issues) {
  if (several(s)) return companies(s, ui, issues)
  const w = s.login.who
  if (!w) return html`<header class="account-bar" data-key="account"><div class="avatar none">${ICONS.user}</div>
      <div class="account-info"><div class="account-line1">${plugin(s.version)}</div><span class="account-shared">${s.login.checked ? '还没有登录' : html`<span class="spinner"></span>`}</span></div>
      <div class="account-actions">${s.login.checked && html`<button type="button" class="btn btn-soft btn-xs" data-act="login">扫码登录钉钉</button>`}${issues}</div></header>`
  return html`<header class="account-bar" data-key="account"><div class="avatar" data-tip="${w.name}${w.org && ` · ${w.org}`}">${[...w.name].at(-1)}<span class="avatar-dot"></span></div>
      <div class="account-info"><div class="account-line1"><span class="account-name">${w.name}</span><span class="account-org">${w.org}</span></div>${plugin(s.version)}</div>
      <div class="account-actions">${issues}<button type="button" class="icon-btn" data-act="menu" aria-label="账号管理" data-tip="账号管理">${ICONS.more}</button></div>
      ${ui.menu && html`<div class="popover-menu open" data-key="menu"><div class="popover-meta"><span class="dot dot-ok"></span><span>本机共用 · ${MODES.find((m) => m[0] === modeOf(s).mode)?.[1]}</span></div>
        <button type="button" class="menu-item" data-act="login">${ICONS.plus}<span>登录另一家公司</span></button>
        ${ui.menu === 'ask' ? html`<div class="menu-confirm" role="alert"><span>${leaveAsk(s, '')}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="menu" data-v="open">取消</button><button type="button" class="btn btn-danger btn-xs" data-act="login-out">确认退出</button></div></div>`
          : html`<button type="button" class="menu-item danger" data-act="menu" data-v="ask">${ICONS.logout}<span>退出登录</span></button>`}</div>`}</header>`
}
/** 登录着几家：一家一行，哪家默认、哪家停了，不用点开就看得到。 @param {State} s @param {Ui} ui @param {unknown} issues */
const companies = (s, ui, issues) => html`<section class="org-stack" aria-label="已登录的钉钉公司" data-key="account">
    <div class="org-stack-head"><span class="org-stack-title">${plugin(s.version)}<span class="count-pill tabular">${s.companies.length} 个账号</span><button type="button" class="help-chip" data-tip="本机所有 bot 共用这些登录；AI 没指定公司时用「默认」那家">i</button></span>
      <div class="org-stack-actions"><button type="button" class="org-add-btn" data-act="login" aria-label="加一家" data-tip="扫码登录另一家公司">${ICONS.plus}<span class="org-add-label">加一家</span></button>${issues}</div></div>
    <div class="org-list">${s.companies.map((c) => company(s, c, ui))}</div></section>`
/** 一家一行。停着的写明原因，按钮跟着原因走：登录没了才是重新登录，监听起不来是重试。 @param {State} s @param {Company} c @param {Ui} ui */
function company(s, c, ui) {
  const out = c.expired, down = c.state === 'stopped', open = ui.menu && ui.of === c.key, dot = out ? 'dot-danger' : down ? 'dot-warn' : 'dot-ok'
  const tip = `${c.org}（${c.name}）：${out ? '登录已过期，别家公司不受影响' : down ? '这家公司的提醒已停，别家不受影响' : `已连接${c.current ? ' · 默认公司' : ''}${s.mode !== 'off' && !c.watch ? ' · 不收这家提醒' : c.state === 'on' && c.why ? ` · ${c.why}` : ''}`}`
  return html`<div class="org-row ${out ? 'is-issue' : down ? 'is-warn' : ''}" data-key="${c.key}"><div class="org-row-top">
      <div class="org-row-main"><span class="dot ${dot}" data-tip="${tip}"></span><span class="org-name" data-tip="${tip}">${c.org}</span>${c.current && html`<span class="default-tag" data-tip="AI 没说是哪家公司时，默认用这家">默认</span>`}${c.quiet && c.watch && !down && html`<button type="button" class="quiet-tag" data-act="join" data-tip="${quietTip(c)}">只提醒</button>`}</div>
      <button type="button" class="icon-btn" data-act="menu" data-id="${c.key}" aria-label="${c.org}管理" data-tip="${c.org}管理">${ICONS.more}</button></div>
    ${down && html`<div class="org-issue-bar"><div class="org-issue-text"><span class="org-inline-status ${out ? 'danger' : 'warn'}">${out ? '登录过期' : '提醒停了'}</span>${!out && c.why && html`<span class="org-why">${c.why}</span>`}</div>${out ? html`<button type="button" class="btn btn-primary btn-xs" data-act="relogin" data-org="${c.org}">重新登录</button>` : c.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="company-retry" data-id="${c.key}">重试</button>` : ''}</div>`}
    ${open && html`<div class="popover-menu open" data-key="menu"><div class="popover-meta"><span class="dot ${dot}"></span><span>${c.name} · ${c.org}</span></div>
      ${!c.current && html`<button type="button" class="menu-item" data-act="prefer" data-id="${c.key}">${ICONS.star}<span>设为默认</span></button>`}
      ${ui.menu === 'ask' ? html`<div class="menu-confirm" role="alert"><span>${leaveAsk(s, c.key)}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="menu" data-id="${c.key}" data-v="open">取消</button><button type="button" class="btn btn-danger btn-xs" data-act="login-out" data-id="${c.key}">确认退出</button></div></div>`
        : html`<button type="button" class="menu-item danger" data-act="menu" data-id="${c.key}" data-v="ask">${ICONS.logout}<span>只退出这家</span></button>`}</div>`}</div>`
}
/** @param {Scan} c @param {string} version @returns {(key: string, body: unknown) => ReturnType<typeof html>} */
const staged = (c, version) => (key, body) => html`
  <div class="sub-header" data-key="head"><button type="button" class="back-btn" data-act="back">${ICONS.back}<span>返回</span></button><span class="sub-title">连接「${c.botName}」</span>${plugin(version)}</div>
  <div class="center-stage view-enter" data-key="${key}"><div class="center-card">${body}</div></div>`
/** @param {NonNullable<Scan['qr']>} q */
const picture = (q) => html`<svg class="qr-svg" viewBox="0 0 ${q.size} ${q.size}" fill="var(--qr-fg)" shape-rendering="crispEdges" aria-label="扫码二维码"><path d="${q.path}"/></svg>`
/** @param {Scan} c @param {boolean} old */
const qr = (c, old) => c.qr && !old
  ? html`<button type="button" class="qr-wrap" data-act="scan-open" data-tip="扫不出来？点一下用浏览器打开" aria-label="用浏览器打开">${picture(c.qr)}</button>`
  : html`<div class="qr-wrap ${old && 'is-dimmed'}">${c.qr && picture(c.qr)}<div class="qr-overlay">${old ? html`<button type="button" class="btn btn-primary btn-sm" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>换一个新的码</span></button>` : html`<span class="spinner"></span>`}</div></div>`
/** 连机器人的每一步。 @param {Scan} c @param {BotRow} r @param {number} now @param {string} version */
function connect(c, r, now, version) {
  const stage = staged(c, version)
  const trouble = c.message && html`<p class="stage-sub warn" role="status">${c.message}</p>`
  if (c.status === 'STARTING' || c.status === 'WAITING') return stage(`qr${c.n}`, html`
    <h1 class="stage-title">扫码选择机器人</h1>
    <p class="stage-sub"><span>可选已有或新建机器人</span><button class="help-chip" type="button" data-tip="连上以后，搜得到它的人发消息它都会理">?</button></p>
    ${qr(c, false)}
    ${c.qr && html`<div class="qr-meta"><span class="countdown-pill tabular">有效期 ${left(c.expiresAt, now)}</span><button type="button" class="btn btn-ghost btn-xs" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>换一个码</span></button></div>`}
    ${trouble}`)
  if (c.status === 'EXPIRED') return stage('expired', html`<h1 class="stage-title">二维码已过期</h1><p class="stage-sub">换一个新码继续连接</p>${qr(c, true)}`)
  if (c.status === 'SCANNED' || c.status === 'SELECTING') return stage('pick', html`
    <div class="brand-emblem">${ICONS.phone}</div><h1 class="stage-title">请在手机上选择机器人</h1><p class="stage-sub">选一个已有机器人，或直接新建</p>${trouble}`)
  if (c.status === 'CREATING' || c.status === 'PUBLISHING') return stage('make', html`
    <div class="brand-emblem"><span class="spinner"></span></div><h1 class="stage-title">${c.status === 'CREATING' ? '正在建机器人' : '正在发布机器人'}</h1>${trouble}`)
  if (c.status === 'APPROVING') return stage('approve', html`
    <div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">等管理员审批</h1><p class="stage-sub">通过后会自动连上，可以先去做别的</p>
    <div class="meta-strip tabular"><span>截止 ${clock(c.expiresAt)}</span><span class="meta-strip-sep"></span><span>重新打开 Orca 会接着等</span></div>${trouble}
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="back">返回列表</button><button type="button" class="btn btn-ghost" data-act="cancel">取消等待</button></div>`)
  if (c.status === 'SUCCESS' && r.connection) return stage('done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">已连上钉钉</h1>
    <div class="bridge-visual"><div class="bridge-node"><span class="bridge-node-name">${r.botName}</span><span class="bridge-node-role">本机 bot</span></div><div class="bridge-line"><span class="bridge-line-dot">${ICONS.check}</span></div><div class="bridge-node"><span class="bridge-node-name">${r.connection.robotName}</span><span class="bridge-node-role">钉钉机器人</span></div></div>
    <p class="stage-sub">搜得到它的人发消息它都会理</p>
    ${c.note && html`<p class="stage-sub warn" role="status">${c.note}</p>`}
    <div class="action-row">${r.connection.named && html`<button type="button" class="btn btn-soft btn-sm" data-act="copy" data-text="${forColleague(r.connection.robotName)}">${ICONS.share}<span>复制给同事</span></button>`}<button type="button" class="btn btn-secondary btn-sm" data-act="copy" data-text="${r.connection.robotId}" data-tip="ID：${r.connection.robotId}">${ICONS.copy}<span>复制 ID</span></button></div>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="cancel">完成</button></div>`)
  return stage('failed', html`
    <div class="brand-emblem danger">${ICONS.alertLg}</div><h1 class="stage-title">没连上</h1><p class="stage-sub wide">${c.message}</p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="connect" data-id="${c.botId}">重新扫码</button><button type="button" class="btn btn-secondary" data-act="cancel">返回</button></div>`)
}
/** 停在圆点上看到的：通了多久、上次什么时候收到、有没有在等的。 @param {BotRow} r @param {number} now */
function dotTip(r, now) {
  const c = r.connection, t = c?.live; if (!c) return '未连接钉钉机器人'
  const wait = t?.waiting ? `，有 ${t.waiting} 句在等 bot 回答` : ''
  return c.health.tone === 'success' && t ? `已连接 · 持续 ${lasted((now - t.since) / 1000)}，${t.lastAt ? `${ago(t.lastAt, now)}收到消息` : '还没收到过消息'}${wait}` : c.health.detail + wait
}
/** 一个 bot 一行。 @param {State} s @param {BotRow} r @param {Ui} ui @param {boolean} blocked @param {number} now */
function row(s, r, ui, blocked, now) {
  const c = r.connection, h = c?.health, scan = s.scan?.botId === r.botId && s.scan.status !== 'SUCCESS' ? s.scan : null, fresh = !!r.foundAt && now - r.foundAt < 60000, key = c?.id ?? r.botId
  const chip = scan ? html`<button type="button" class="status-chip ${['ERROR', 'FAIL', 'EXPIRED'].includes(scan.status) ? 'danger' : 'accent'}" data-act="resume" data-id="${r.botId}"><span>${scan.status === 'APPROVING' ? '待审批' : ['ERROR', 'FAIL', 'EXPIRED'].includes(scan.status) ? '没连上' : '连接中'}</span></button>`
    : h && h.tone !== 'success' ? html`<button type="button" class="status-chip ${h.tone === 'danger' ? 'danger' : 'warn'}" data-act="toggle" data-id="${key}">${ICONS.alert}<span>${h.word}</span></button>` : ''
  const link = (/** @type {string} */ text) => html`<button type="button" class="btn btn-primary btn-xs" data-act="connect" data-id="${r.botId}" ${blocked && 'disabled'}>${text}</button>`
  const settings = html`<button type="button" class="btn btn-ghost btn-xs" data-act="web" data-bot="${c?.id}" data-tip="在浏览器打开详细设置">${ICONS.sliders}<span>设置</span></button>`
  if (!c) return html`
    <div class="bot-row ${fresh && 'is-new'}" data-key="${key}"><div class="bot-top">
      <div class="bot-identity"><span class="dot ${scan ? 'dot-warn dot-pulse' : 'dot-idle'}" data-tip="${dotTip(r, now)}"></span><span class="bot-name">${r.botName}</span>${fresh && html`<span class="new-badge">刚发现</span>`}</div>
      ${chip || link('连接')}</div>
      ${scan?.status === 'APPROVING' && html`<div class="bot-bottom"><span class="row-note tabular">截止 ${clock(scan.expiresAt)}</span><div class="row-actions"><button type="button" class="btn btn-ghost btn-xs" data-act="cancel">取消等待</button></div></div>`}</div>`
  const dot = h?.tone === 'success' ? 'dot-ok' : h?.tone === 'danger' ? 'dot-danger' : 'dot-warn dot-pulse'
  return html`
    <div class="bot-row" data-key="${key}"><div class="bot-top">
      <div class="bot-identity"><span class="dot ${dot}" data-tip="${dotTip(r, now)}"></span><div class="bot-pair"><span class="bot-name">${r.botName}</span><span class="bot-link-arrow">${ICONS.arrowRight}</span><span class="robot-name">${c.robotName}</span></div></div>
      ${chip}</div>
      ${h && h.tone !== 'success' && ui.open === key && html`<div class="row-alert-strip open"><span>${h.detail}${h.how && `。${h.how}`}</span>${h.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="retry">立即重试</button>` : h.act === 'settings' ? settings : ''}</div>`}
      ${s.scan?.botId === r.botId && s.scan.status === 'SUCCESS' && s.scan.note && html`<div class="row-alert-strip open"><span>${s.scan.note}</span><button type="button" class="btn btn-secondary btn-xs" data-act="cancel">知道了</button></div>`}
      <div class="bot-bottom">
        <div class="copy-group">${c.named && html`<button type="button" class="copy-chip primary-chip" data-act="copy" data-text="${forColleague(c.robotName)}" data-tip="复制一段话给同事，说明怎么搜机器人和拉进群">${ICONS.share}<span>复制给同事</span></button>`}${c.robotId && html`<button type="button" class="copy-chip" data-act="copy" data-text="${c.robotId}" data-tip="复制机器人 ID：${c.robotId}">${ICONS.copy}<span>复制 ID</span></button>`}</div>
        <div class="row-actions">${ui.asking === key ? html`<button type="button" class="btn btn-danger btn-xs" data-act="cut" data-id="${c.id}" data-tip="不会删钉钉里的机器人">确认断开</button><button type="button" class="btn btn-ghost btn-xs" data-act="ask-cut" data-id="">取消</button>`
          : html`${r.gone ? '' : h?.act === 'reconnect' ? link('重连') : settings}<button type="button" class="btn btn-danger-ghost btn-xs" data-act="ask-cut" data-id="${key}">断开</button>`}</div>
      </div></div>`
}
/** 开模式的地方要不要说技能没装。 @param {State} s */
const lacks = (s) => !s.ai.on && modeOf(s).at !== 'login' && modeOf(s).bots.length > 0
/** 顶上一行轻提示，一次只有一条，关掉以后不再出现。 @param {State} s */
function hint(s) {
  const [text, go, shut] = !s.checkedAt ? [] : !s.ai.asked ? ['AI 技能还没安装', '去安装', 'ai-no'] : s.tool.ask ? ['旧版下载的 dws 还在', '去处理', 'tool-keep'] : []
  return text && html`<div class="hint-strip" data-key="hint-${shut}"><span>${text}</span><button type="button" class="btn btn-ghost btn-xs" data-act="web" data-tab="preferences">${go}</button><button type="button" class="icon-btn small" data-act="${shut}" aria-label="不再提示" data-tip="不再提示">${ICONS.close}</button></div>`
}
/** @param {State} s @param {Ui} ui @param {number} now */
function list(s, ui, now) {
  const open = s.issues.filter((i) => !i.endAt), blocked = !s.checkedAt || !s.canKeep || s.problems.some((p) => p.blocks), count = s.rows.filter((r) => !r.gone).length
  const act = (/** @type {typeof open[number]} */ i) => i.act === 'reconnect' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="connect" data-id="${i.botId}" ${blocked && 'disabled'}>重连</button>` : i.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="retry">重试</button>` : i.act === 'settings' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-bot="${i.id}">设置</button>` : i.act === 'events' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-tab="events">设置</button>` : i.act === 'login' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="login">扫码登录钉钉</button>` : ''
  return html`
    ${account(s, ui, open.length > 0 && html`<button type="button" class="issue-pill ${ui.drawer && 'open'}" data-act="drawer" data-tip="点开查看异常原因和处理方式">${ICONS.alert}<span class="tabular">${open.length}</span></button>`)}
    ${open.length > 0 && ui.drawer && html`<div class="issue-drawer-wrap open" data-key="drawer"><section class="issue-drawer" aria-label="异常详情"><div class="issue-drawer-head"><span>${open.length} 处需要关注</span><button type="button" class="icon-btn small" data-act="drawer" aria-label="关闭" data-tip="关闭">${ICONS.close}</button></div>
      ${open.map((i) => html`<div class="issue-item" data-key="${i.key}"><div class="issue-item-main"><div class="issue-item-title"><span class="dot ${i.level === 'danger' ? 'dot-danger' : 'dot-warn'}"></span><span>${i.source}</span></div><span class="issue-item-desc">${i.msg}</span></div>${act(i)}</div>`)}</section></div>`}
    ${strip(s)}${!(ui.modes && lacks(s)) && hint(s)}
    <div class="panel-main" data-key="main"><div class="panel-scroll" data-key="list"><div class="panel-inner">
      <div class="section-head"><div class="section-head-left"><span class="section-title">本机 bot</span><span class="count-pill tabular">${count}</span><button class="help-chip" type="button" data-tip="这里只显示这台电脑上的 bot">i</button></div></div>
      <div class="bot-list">${s.rows.map((r) => row(s, r, ui, blocked, now))}</div>
      ${!s.rows.length && html`<div class="empty">${s.checkedAt ? s.problems.some((p) => p.id === 'bots') ? '' : '还没有 bot' : html`<span class="spinner"></span>`}</div>`}</div></div>${ui.modes && modes(s, ui)}</div>
    <footer class="panel-footer" data-key="foot">${capsule(s, ui)}
      <button type="button" class="footer-link" data-act="web"><span>更多设置</span>${ICONS.external}</button></footer>`
}
// ---------- 个人事件的三种模式 ----------
/** 全自动开着时一直在的那一条。停了就如实说停了。 @param {State} s */
function strip(s) {
  const m = modeOf(s); if (m.mode !== 'auto' || (m.at !== 'auto' && m.at !== 'stop')) return ''
  const stop = m.at === 'stop', name = html`<span class="auto-bot"> · ${m.name}</span>`
  return html`<div class="auto-strip ${stop && 'is-danger'}" role="status" data-key="auto-${m.at}"><div class="auto-left" data-tip="${stop ? `${stopped(m)}${m.none ? '' : m.auth ? '，先只提醒你' : '，请换一个 bot 或回到静默'}` : `全自动运行中 · 由「${m.name}」代你处理`}"><span class="dot ${stop ? 'dot-danger' : 'dot-warn dot-pulse'}"></span><span class="auto-text">${stop ? '全自动已暂停' : '全自动运行中'}${name}</span></div>
      ${stop ? html`<button type="button" class="btn btn-xs auto-btn" data-act="modes" data-v="open" data-tip="${m.none || m.auth ? '去查看原因与重试' : '换一个 bot 继续，或回到静默'}">处理</button>` : html`<button type="button" class="btn btn-xs auto-btn" data-act="mode" data-v="copilot" data-tip="点一下立即结束全自动，切回副驾驶">切回</button>`}</div>`
}
/** 底栏上的胶囊：现在是哪一种，点开能换。 @param {State} s @param {Ui} ui */
function capsule(s, ui) {
  const m = modeOf(s), auto = m.mode === 'auto', [cls, dot, long, short, tip] = m.at === 'choose' ? ['is-warn', 'dot-warn dot-pulse', '个人事件 · 待选 bot', '待选 bot', '已升级为三种模式，请选一个本机 bot 继续']
    : m.at === 'stop' ? ['is-danger', 'dot-danger', m.none ? `全自动 · ${m.bad} 没开成` : m.auth ? `全自动已暂停${m.halt?.why === 'auth' ? ' · 要授权' : ''}` : `${auto ? '全自动已暂停' : '事件已暂停'} · 换 bot`, '已暂停', m.none || m.auth ? stopped(m) : `${stopped(m)}，点此换一个 bot 或回到静默`]
      : (m.at === 'copilot' || m.at === 'auto') && m.failed ? ['is-danger', 'dot-danger', `${auto ? '全自动' : '副驾驶'} · ${m.failed} 没开成`, `${auto ? '全自动' : '副驾驶'}(${m.failed})`, `${auto ? '全自动' : '副驾驶'}运行中（${m.name}），有 ${m.failed} 项没开成`]
        : m.at === 'auto' ? ['is-auto', 'dot-warn dot-pulse', `全自动 · ${m.name}`, '全自动', `全自动运行中（${m.name}），点此切换模式`]
          : m.at === 'copilot' ? ['', 'dot-ok', `副驾驶 · ${m.name}`, '副驾驶', `副驾驶运行中（${m.name}），点此切换模式或换 bot`] : ['', 'dot-idle', '个人事件 · 静默', '静默', '点此切换个人事件模式（静默 / 副驾驶 / 全自动）']
  return html`<button type="button" class="mode-trigger ${cls} ${ui.modes && 'open'}" id="modes" data-act="modes" aria-expanded="${String(ui.modes)}" aria-controls="mode-pop" ${!ui.modes && html`data-tip="${tip}"`}><span class="dot ${dot}"></span><span class="mode-label mode-long">${long}</span><span class="mode-label mode-short">${short}</span><span class="mode-arrow ${ui.modes && 'down'}">${ICONS.chevronUp}</span></button>`
}
/** @param {BotRow[]} bots @param {string} at */
const options = (bots, at) => bots.map((r) => html`<option value="${r.botId}" ${r.botId === at && 'selected'}>${r.botName}</option>`)
/** 向上展开的轻面板：标题和底行固定，中间能滚。 @param {State} s @param {Ui} ui */
function modes(s, ui) {
  const m = modeOf(s, ui.pick), on = m.at === 'copilot' || m.at === 'auto', no = m.at === 'login' || !m.bots.length, name = m.bots.find((r) => r.botId === m.pick)?.botName ?? ''
  const pick = (/** @type {string} */ label, /** @type {BotRow[]} */ bots) => html`<select class="pop-select" data-in="pick" aria-label="${label}">${options(bots, m.pick)}</select>`
  const failed = m.bad > 0 && (on ? m.failed : m.none ? m.bad : 0), more = failed ? html`<div class="pop-alert danger" data-key="failed"><span>有 ${failed} 项事件没开成（如另一程序在收或公司未开通）。</span><div class="pop-end">${m.none && html`<button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">回到静默</button>`}<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-tab="events"><span>去查看原因与重试</span>${ICONS.external}</button></div></div>` : ''
  const extra = m.at === 'login' ? html`<div class="pop-alert warn" data-key="login"><span>请先登录钉钉</span><div class="pop-end"><button type="button" class="btn btn-primary btn-xs" data-act="login">扫码登录钉钉</button></div></div>`
    : !m.bots.length ? html`<div class="pop-alert warn" data-key="none"><span>这台电脑还没有 bot，请先在 Orca 左侧新建一个，才能开启副驾驶或全自动。</span></div>`
      : ui.sure ? html`<div class="pop-alert warn" role="alert" data-key="sure"><strong>确认开启「全自动」？</strong><span>「${name}」会以你的名义在钉钉里发消息、办事。</span><div class="pop-line"><span class="pop-label">交给</span>${pick('选择自动处理的 bot', m.bots)}</div>
        <label class="pop-check"><input type="checkbox" data-in="ack"><span>我已知晓，确认由它代办</span></label><div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="unsure">取消</button><button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="auto" data-bot="${m.pick}" ${!ui.ack && 'disabled'}>开启全自动</button></div></div>`
        : m.at === 'choose' ? html`<div class="pop-alert warn" data-key="choose"><span>个人事件已升级，之前开着的 ${m.halt?.n} 项已先暂停。选个本机 bot 即可恢复：</span><div class="pop-line">${pick('选择本机 bot', m.bots)}<button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="copilot" data-bot="${m.pick}">继续</button></div></div>`
          : m.auth ? html`<div class="pop-alert danger" data-key="auth"><span>${stopped(m)}，先只提醒你。</span><div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">回到静默</button><button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="auto" data-bot="${s.modeBot?.id ?? ''}">重试</button></div></div>`
          : m.at === 'stop' && !m.none ? html`<div class="pop-alert danger" data-key="stop"><span>${stopped(m)}。</span>${m.others.length > 0 && html`<div class="pop-line">${pick('改选其他本机 bot', m.others)}<button type="button" class="btn btn-primary btn-xs" data-act="mode" data-v="${m.mode}" data-bot="${m.pick}">恢复</button></div>`}<div class="pop-end"><button type="button" class="btn btn-ghost btn-xs" data-act="mode" data-v="off">回到静默</button></div></div>`
            : on || m.none ? html`<div class="pop-row" data-key="bot"><span class="pop-label">交给 bot</span><select class="pop-select" data-in="swap" aria-label="选择负责个人事件的本机 bot">${options(m.bots, s.modeBot?.id ?? '')}</select></div>${more}` : ''
  return html`<div class="mode-pop" id="mode-pop" role="dialog" aria-label="个人事件模式" data-key="modes"><div class="mode-pop-head"><span class="mode-pop-title">个人事件模式</span><button type="button" class="icon-btn small" data-act="modes" aria-label="关闭" data-tip="关闭">${ICONS.close}</button></div>
      <div class="mode-pop-scroll"><div class="mode-opts" role="radiogroup" aria-label="个人事件模式">${MODES.map(([id, title, scene, desc]) => { const cur = m.at !== 'choose' && m.mode === id && !(id === 'auto' && ui.sure), dis = id !== 'off' && no; return html`<button type="button" class="mode-opt ${cur && (id === 'auto' ? 'active-auto' : 'active')}" role="radio" aria-checked="${String(cur)}" data-act="${id === 'auto' ? 'sure' : 'mode'}" data-v="${id}" data-bot="${id === 'off' ? '' : m.pick}" ${dis && 'disabled'}><span class="mode-opt-main"><span class="mode-opt-name"><span>${title}</span><span class="mode-opt-scene">${scene}</span></span><span class="mode-opt-desc">${desc}</span></span>${cur && html`<span class="mode-opt-mark">${ICONS.check}</span>`}</button>` })}</div>${extra}${lacks(s) && html`<div class="pop-row pop-need" data-key="skill"><span class="pop-label">${NEED_SKILL}</span><button type="button" class="btn btn-secondary btn-xs" data-act="ai-yes">安装</button></div>`}</div>
      <div class="pop-foot"><span class="pop-foot-hint">详细事件状态在网页查看</span><button type="button" class="btn btn-ghost btn-xs" data-act="web" data-tab="events"><span>展开详情</span>${ICONS.external}</button></div></div>`
}
