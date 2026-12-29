// 面板长什么样：给它现在的情况，返回网页代码。不碰页面，也不联网。
import { ago, clock, forColleague, html, ICONS, lasted, left } from './common.js'
/** @import { BotRow, Login, Scan, State } from '../protocol' */
/** 只在这一次打开里有用的：异常展开没有、哪一行展开着、哪一行在问要不要断开、账号菜单（ask 是在问要不要退出）。 @typedef {{ drawer: boolean; open: string; asking: string; busy: string; menu: '' | 'open' | 'ask' }} Ui */
const NONE = '还没有'
/** 个人事件开着几个。 @param {State} s */
const onOf = (s) => `${s.events.filter((e) => e.status === 'on').length}/${s.events.length}`
/** @param {State} s @param {Ui} ui */
export function panel(s, ui, now = Date.now()) {
  const v = s.view, r = v.at === 'connect' ? s.rows.find((x) => x.botId === v.botId) : undefined, c = r && s.scan?.botId === r.botId ? s.scan : null
  return v.at === 'login' ? login(s.login, now) : r && c ? connect(c, r, now) : list(s, ui, now)
}
/** 登录的每一步。登录只是给 bot 用钉钉的，不登录也能连机器人，所以每一屏都回得去。 @param {Login} l @param {number} now */
function login(l, now) {
  const c = l.step, at = c?.status ?? 'ENV', shared = '登录一次，本机 bot 共用'
  const page = (/** @type {string} */ key, /** @type {unknown} */ body) => html`${at !== 'SUCCESS' && html`<div class="sub-header" data-key="head"><button type="button" class="back-btn" data-act="login-close">${ICONS.back}<span>返回</span></button></div>`}<div class="center-stage view-enter" data-key="login-${key}"><div class="center-card">${body}</div></div>`
  const again = (/** @type {string} */ text, icon = true) => html`<div class="action-row"><button type="button" class="btn btn-primary" data-act="login">${icon && ICONS.refresh}<span>${text}</span></button></div>`
  if (at === 'ENV' || at === 'TOOL' || at === 'CODE') {
    const now = ['ENV', 'TOOL', 'CODE'].indexOf(at)
    return page('prep', html`<div class="brand-emblem">${ICONS.brand}</div><h1 class="stage-title">连接钉钉</h1><p class="stage-sub">${shared}</p>
      <div class="prep-card"><div class="progress-track"><div class="progress-fill at-${now}"></div></div><div class="prep-steps">${['检查本机环境', '准备登录工具', '生成登录二维码'].map((t, i) => html`<div class="prep-step ${i < now ? 'done' : i === now ? 'active' : ''}">${i < now ? html`<span class="ok-mark">${ICONS.check}</span>` : i === now ? html`<span class="spinner"></span>` : html`<span class="prep-dot">·</span>`}<span>${t}</span></div>`)}</div></div>`)
  }
  if (c && (at === 'WAITING' || at === 'EXPIRED')) return page(at + c.n, html`
    <div class="brand-emblem small">${ICONS.brand}</div><h1 class="stage-title">扫码登录钉钉</h1>
    ${at === 'EXPIRED' ? html`<p class="stage-sub">二维码已失效</p><div class="qr-wrap is-dimmed">${c.qr && picture(c.qr)}<div class="qr-overlay"><button type="button" class="btn btn-primary btn-sm" data-act="login">${ICONS.refresh}<span>换一个新的码</span></button></div></div>`
      : html`<p class="stage-sub"><span>用手机钉钉扫一扫</span><button class="help-chip" type="button" data-tip="打开手机钉钉 → 右上角「+」→「扫一扫」">?</button></p>
        <button type="button" class="qr-wrap" data-act="login-open" data-tip="扫不出来？点一下用浏览器打开" aria-label="用浏览器打开">${c.qr && picture(c.qr)}</button>
        <div class="qr-meta"><span class="countdown-pill tabular">有效期 ${left(c.expiresAt, now)}</span><button type="button" class="btn btn-ghost btn-xs" data-act="login">${ICONS.refresh}<span>换一个码</span></button></div>
        ${c.message ? html`<p class="stage-sub warn" role="status">${c.message}</p>` : html`<span class="scope-tag">${shared}</span>`}`}`)
  if (at === 'SUCCESS' && l.who) return page('done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">登录成功</h1>
    <div class="meta-strip"><strong class="strong">${l.who.name}</strong>${l.who.org && html`<span class="meta-strip-sep"></span><span>${l.who.org}</span>`}</div><span class="scope-tag">本机所有 bot 均可使用</span>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login-close">进入面板</button></div>`)
  if (at === 'OFFLINE') return page('offline', html`<div class="brand-emblem warn">${ICONS.wifiOff}</div><h1 class="stage-title">连不上网络</h1><p class="stage-sub">请检查这台电脑的网络连接</p>${again('重试')}`)
  if (at === 'DENIED') return page('denied', html`<div class="brand-emblem danger">${ICONS.lock}</div><h1 class="stage-title">暂未开通权限</h1>
    <p class="stage-sub">${c?.admin ? html`请找管理员 <strong class="strong">${c.admin}</strong> 开通后重试` : '请联系公司管理员开通'}</p>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="login">重新检查</button><button type="button" class="btn btn-secondary" data-act="copy" data-text="请帮我在钉钉管理后台开通『CLI 数据访问权限』，谢谢！">${ICONS.copy}<span>复制申请话术</span></button></div>`)
  return page('failed', html`<div class="brand-emblem danger">${ICONS.alertLg}</div><h1 class="stage-title">没连上</h1><p class="stage-sub wide">${c?.message}</p>${again('重试')}`)
}
/** 顶上那一条：登录着的是谁。 @param {State} s @param {Ui} ui @param {unknown} issues */
function account(s, ui, issues) {
  const w = s.login.who
  if (!w) return html`<header class="account-bar" data-key="account"><div class="avatar none">${ICONS.user}</div>
      <div class="account-info"><div class="account-line1"><span class="account-name">钉钉登录</span></div><span class="account-shared">${s.login.checked ? NONE : html`<span class="spinner"></span>`}</span></div>
      <div class="account-actions">${s.login.checked && html`<button type="button" class="btn btn-soft btn-xs" data-act="login">扫码登录钉钉</button>`}${issues}</div></header>`
  return html`<header class="account-bar" data-key="account"><div class="avatar" data-tip="${w.name}${w.org && ` · ${w.org}`}">${[...w.name].at(-1)}<span class="avatar-dot"></span></div>
      <div class="account-info"><div class="account-line1"><span class="account-name">${w.name}</span><span class="account-org">${w.org}</span></div><span class="account-shared">本机共用</span></div>
      <div class="account-actions">${issues}<button type="button" class="icon-btn" data-act="menu" aria-label="账号管理" data-tip="账号管理">${ICONS.more}</button></div>
      ${ui.menu && html`<div class="popover-menu open" data-key="menu"><div class="popover-meta"><span class="dot dot-ok"></span><span>本机共用 · 事件 ${onOf(s)}</span></div>
        <button type="button" class="menu-item" data-act="login">${ICONS.switchUser}<span>换一个账号</span></button>
        ${ui.menu === 'ask' ? html`<div class="menu-confirm"><span>确认退出？</span><div class="row-actions"><button type="button" class="btn btn-danger btn-xs" data-act="login-out" data-tip="这台电脑上的 bot 也不能再用钉钉">退出</button><button type="button" class="btn btn-ghost btn-xs" data-act="menu" data-v="open">取消</button></div></div>`
          : html`<button type="button" class="menu-item danger" data-act="menu" data-v="ask">${ICONS.logout}<span>退出登录</span></button>`}</div>`}</header>`
}
/** @param {Scan} c @param {string} key @param {unknown} body */
const stage = (c, key, body) => html`
  <div class="sub-header" data-key="head"><button type="button" class="back-btn" data-act="back">${ICONS.back}<span>返回</span></button><span class="sub-title">连接「${c.botName}」</span><span class="head-gap"></span></div>
  <div class="center-stage view-enter" data-key="${key}"><div class="center-card">${body}</div></div>`
/** @param {NonNullable<Scan['qr']>} q */
const picture = (q) => html`<svg class="qr-svg" viewBox="0 0 ${q.size} ${q.size}" fill="var(--qr-fg)" shape-rendering="crispEdges" aria-label="扫码二维码"><path d="${q.path}"/></svg>`
/** @param {Scan} c @param {boolean} old */
const qr = (c, old) => c.qr && !old
  ? html`<button type="button" class="qr-wrap" data-act="scan-open" data-tip="扫不出来？点一下用浏览器打开" aria-label="用浏览器打开">${picture(c.qr)}</button>`
  : html`<div class="qr-wrap ${old && 'is-dimmed'}">${c.qr && picture(c.qr)}<div class="qr-overlay">${old ? html`<button type="button" class="btn btn-primary btn-sm" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>换一个新的码</span></button>` : html`<span class="spinner"></span>`}</div></div>`
/** 连机器人的每一步。 @param {Scan} c @param {BotRow} r @param {number} now */
function connect(c, r, now) {
  const trouble = c.message && html`<p class="stage-sub warn" role="status">${c.message}</p>`
  if (c.status === 'STARTING' || c.status === 'WAITING') return stage(c, `qr${c.n}`, html`
    <h1 class="stage-title">扫码选择机器人</h1>
    <p class="stage-sub"><span>可选已有或新建机器人</span><button class="help-chip" type="button" data-tip="默认仅自己可用，连上后可在更多设置里放宽给同事">?</button></p>
    ${qr(c, false)}
    ${c.qr && html`<div class="qr-meta"><span class="countdown-pill tabular">有效期 ${left(c.expiresAt, now)}</span><button type="button" class="btn btn-ghost btn-xs" data-act="connect" data-id="${c.botId}">${ICONS.refresh}<span>换一个码</span></button></div>`}
    ${trouble}`)
  if (c.status === 'EXPIRED') return stage(c, 'expired', html`<h1 class="stage-title">二维码已过期</h1><p class="stage-sub">换一个新码继续连接</p>${qr(c, true)}`)
  if (c.status === 'SCANNED' || c.status === 'SELECTING') return stage(c, 'pick', html`
    <div class="brand-emblem">${ICONS.phone}</div><h1 class="stage-title">请在手机上选择机器人</h1><p class="stage-sub">选一个已有机器人，或直接新建</p>${trouble}`)
  if (c.status === 'CREATING' || c.status === 'PUBLISHING') return stage(c, 'make', html`
    <div class="brand-emblem"><span class="spinner"></span></div><h1 class="stage-title">${c.status === 'CREATING' ? '正在建机器人' : '正在发布机器人'}</h1>${trouble}`)
  if (c.status === 'APPROVING') return stage(c, 'approve', html`
    <div class="brand-emblem warn">${ICONS.clock}</div><h1 class="stage-title">等管理员审批</h1><p class="stage-sub">通过后会自动连上，可以先去做别的</p>
    <div class="meta-strip tabular"><span>截止 ${clock(c.expiresAt)}</span><span class="meta-strip-sep"></span><span>重新打开 Orca 会接着等</span></div>${trouble}
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="back">返回列表</button><button type="button" class="btn btn-ghost" data-act="cancel">取消等待</button></div>`)
  if (c.status === 'SUCCESS' && r.connection) return stage(c, 'done', html`
    <div class="brand-emblem ok">${ICONS.checkLg}</div><h1 class="stage-title">已连上钉钉</h1>
    <div class="bridge-visual"><div class="bridge-node"><span class="bridge-node-name">${r.botName}</span><span class="bridge-node-role">本机 bot</span></div><div class="bridge-line"><span class="bridge-line-dot">${ICONS.check}</span></div><div class="bridge-node"><span class="bridge-node-name">${r.connection.robotName}</span><span class="bridge-node-role">钉钉机器人</span></div></div>
    ${c.note && html`<p class="stage-sub warn" role="status">${c.note}</p>`}
    <div class="action-row">${r.connection.named && html`<button type="button" class="btn btn-soft btn-sm" data-act="copy" data-text="${forColleague(r.connection.robotName)}">${ICONS.share}<span>复制给同事</span></button>`}<button type="button" class="btn btn-secondary btn-sm" data-act="copy" data-text="${r.connection.robotId}" data-tip="ID：${r.connection.robotId}">${ICONS.copy}<span>复制 ID</span></button></div>
    <div class="action-row"><button type="button" class="btn btn-primary" data-act="cancel">完成</button></div>`)
  return stage(c, 'failed', html`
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
/** @param {State} s @param {Ui} ui @param {number} now */
function list(s, ui, now) {
  const open = s.issues.filter((i) => !i.endAt), blocked = !s.checkedAt || !s.canKeep || s.problems.some((p) => p.blocks), count = s.rows.filter((r) => !r.gone).length
  const act = (/** @type {typeof open[number]} */ i) => i.act === 'reconnect' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="connect" data-id="${i.botId}" ${blocked && 'disabled'}>重连</button>` : i.act === 'retry' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="retry">重试</button>` : i.act === 'settings' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-bot="${i.id}">设置</button>` : i.act === 'events' ? html`<button type="button" class="btn btn-secondary btn-xs" data-act="web" data-tab="events">设置</button>` : i.act === 'login' ? html`<button type="button" class="btn btn-primary btn-xs" data-act="login">扫码登录钉钉</button>` : ''
  return html`
    ${account(s, ui, open.length > 0 && html`<button type="button" class="issue-pill ${ui.drawer && 'open'}" data-act="drawer" data-tip="点开查看异常原因和处理方式">${ICONS.alert}<span class="tabular">${open.length}</span></button>`)}
    ${open.length > 0 && ui.drawer && html`<div class="issue-drawer-wrap open" data-key="drawer"><section class="issue-drawer" aria-label="异常详情"><div class="issue-drawer-head"><span>${open.length} 处需要关注</span><button type="button" class="icon-btn small" data-act="drawer" aria-label="关闭" data-tip="关闭">${ICONS.close}</button></div>
      ${open.map((i) => html`<div class="issue-item" data-key="${i.key}"><div class="issue-item-main"><div class="issue-item-title"><span class="dot ${i.level === 'danger' ? 'dot-danger' : 'dot-warn'}"></span><span>${i.source}</span></div><span class="issue-item-desc">${i.msg}</span></div>${act(i)}</div>`)}</section></div>`}
    <div class="panel-scroll" data-key="list"><div class="panel-inner">
      <div class="section-head"><div class="section-head-left"><span class="section-title">本机 bot</span><span class="count-pill tabular">${count}</span><button class="help-chip" type="button" data-tip="这里只显示这台电脑上的 bot">i</button></div></div>
      <div class="bot-list">${s.rows.map((r) => row(s, r, ui, blocked, now))}</div>
      ${!s.rows.length && html`<div class="empty">${s.checkedAt ? s.problems.some((p) => p.id === 'bots') ? '' : '还没有 bot' : html`<span class="spinner"></span>`}</div>`}</div></div>
    <footer class="panel-footer" data-key="foot"><button type="button" class="footer-status" data-act="web" data-tab="events" data-tip="在浏览器查看个人事件开关"><span class="dot ${s.events.some((e) => e.on && e.status === 'failed') ? 'dot-danger' : s.events.some((e) => e.status === 'on') ? 'dot-ok' : 'dot-muted'}"></span><span class="tabular footer-events-long">个人事件 ${onOf(s)}</span><span class="tabular footer-events-short">事件 ${onOf(s)}</span></button>
      <button type="button" class="footer-link" data-act="web"><span>更多设置</span>${ICONS.external}</button></footer>`
}
