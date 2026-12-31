// 本机网页长什么样：给它现在的情况，返回网页代码。不碰页面，也不联网。
import { ago, EVENTS, forColleague, html, ICONS, lasted, leaveAsk, modeOf, MODES, NEED_SKILL, quietTip, several, stopped, versionOf, when } from './common.js'
/** @import { BotRow, Company, Connection, FieldView, State } from '../protocol' */
/** 只在这个标签页里有用的：在哪一页、选了哪个连接……
 * sure 是在问要不要开全自动，ack 是勾了没有，pick 是下拉框里选的 bot。of 是在看、在问哪一家公司；cutting 是在问要不要删哪一份 dws。
 * @typedef {{ tab: string; bot: string; manual: boolean; eye: boolean; leaving: boolean; filter: string; dirty: boolean; sure: boolean; ack: boolean; pick: string; of: string; cutting: string }} Ui */
/** @typedef {BotRow & { connection: Connection }} Linked */
export const TABS = ['connections', 'events', 'preferences', 'issues', 'account']
const NONE = '还没有'
/** @param {State} s @returns {Linked[]} */
const linkedOf = (s) => /** @type {Linked[]} */ (s.rows.filter((r) => r.connection))
/** 现在选着的那个连接。可以用连接的编号，也可以用 bot 的编号来选。 @param {State} s @param {Ui} ui */
export const chosen = (s, ui) => { const all = linkedOf(s); return all.find((r) => r.connection.id === ui.bot || r.botId === ui.bot) ?? all[0] }
/** @param {State} s @param {FieldView[]} fields @param {Ui} ui */
export function page(s, fields, ui, now = Date.now()) {
  const open = s.issues.filter((i) => !i.endAt).length, linked = linkedOf(s).length, m = modeOf(s), auto = m.mode === 'auto' ? '全自动' : '副驾驶'
  const [mark, kind] = m.at === 'login' ? ['未登录', ''] : m.at === 'choose' ? ['待选 bot', 'warn'] : m.at === 'stop' ? ['已暂停', 'danger'] : m.at === 'off' ? ['静默', ''] : m.failed ? [`${auto} · ${m.failed} 失败`, 'danger'] : [auto, m.at === 'auto' ? 'warn' : 'ok']
  const nav = (/** @type {string} */ id, /** @type {string} */ label, /** @type {unknown} */ icon, /** @type {unknown} */ badge = '', kind = '') => html`<button class="nav-item ${ui.tab === id && 'active'}" data-act="tab" data-id="${id}">${icon}<span>${label}</span>${badge ? html`<span class="nav-badge tabular ${kind}">${badge}</span>` : ''}</button>`
  return html`
    <aside class="rail" aria-label="设置导航">
      <div class="brand-lockup"><div class="brand-mark">${ICONS.brand}</div><div class="brand-text"><span class="brand-line"><span class="brand-name">钉钉设置</span>${versionOf(s.version)}</span><span class="brand-sub"><span class="dot dot-ok"></span>本机运行中</span></div></div>
      <nav class="nav-list">${nav('connections', '机器人连接', ICONS.bot, linked)}${nav('events', '个人事件', ICONS.bell, mark, kind)}${nav('preferences', '其他设置', ICONS.webSliders)}${nav('issues', '最近问题', ICONS.webAlert, open, 'warn')}${nav('account', '账号与数据', ICONS.user, several(s) ? `${s.companies.length} 家` : '', s.companies.some((c) => c.expired) ? 'danger' : '')}</nav>
      <div class="rail-footer"><div class="rail-user">${face(s)}<div class="rail-user-info"><span class="rail-user-name">${s.login.who?.name ?? '钉钉登录'}</span><span class="rail-user-org">${s.login.who ? several(s) ? `已登 ${s.companies.length} 家 · 默认 ${s.login.who.org}` : s.login.who.org : s.login.checked ? NONE : ''}</span></div></div></div>
    </aside>
    <main class="workspace"><div data-key="${ui.tab}">${ui.tab === 'events' ? events(s, ui, now) : ui.tab === 'preferences' ? preferences(s, fields, ui) : ui.tab === 'issues' ? problems(s, ui, now) : ui.tab === 'account' ? account(s, ui) : connections(s, ui, now)}</div></main>`
}
/** @param {string} title @param {string} sub @param {unknown} right */
const head = (title, sub, right = '') => html`<header class="page-head"><div><h1 class="page-title">${title}</h1>${sub && html`<p class="page-sub">${sub}</p>`}</div>${right}</header>`
/** @param {string} act @param {string} now @param {[string, string][]} all @param {string} label */
const seg = (act, now, all, label) => html`<div class="seg" role="radiogroup" aria-label="${label}">${all.map(([v, text]) => html`<button class="seg-btn ${now === v && 'active'}" role="radio" aria-checked="${String(now === v)}" data-act="${act}" data-v="${v}">${text}</button>`)}</div>`
/** @param {string} tip */
const help = (tip) => html`<button class="help-chip" type="button" data-tip="${tip}">?</button>`
/** @param {string} tone */
const dot = (tone) => (tone === 'success' ? 'dot-ok' : tone === 'danger' ? 'dot-danger' : 'dot-warn')
/** @param {State} s @param {Ui} ui @param {number} now */
function connections(s, ui, now) {
  const all = linkedOf(s), r = chosen(s, ui)
  return html`${head('机器人连接', '查看运行状态，管理谁可以让它发文件')}
    ${r ? html`<div class="bot-tabs">${all.map((x) => html`<button class="bot-tab ${x === r && 'active'}" data-key="${x.connection.id}" data-act="bot" data-id="${x.connection.id}"><div class="bot-tab-top"><span class="bot-tab-name"><span class="dot ${dot(x.connection.health.tone)}"></span>${x.botName}</span><span class="status-pill ${x.connection.health.tone === 'success' ? 'ok' : x.connection.health.tone}">${x.connection.health.word}</span></div><span class="bot-tab-robot">钉钉：${x.connection.robotName}</span></button>`)}</div>
      ${detail(r, ui, now)}` : html`<section class="panel-surface"><div class="empty-inline big">${s.checkedAt ? '还没有连上的机器人' : '正在读取…'}</div></section>`}
    ${manual(s, ui)}`
}
/** @param {Linked} r @param {Ui} ui @param {number} now */
function detail(r, ui, now) {
  const c = r.connection, t = c.live, on = c.health.tone === 'success'
  return html`<section class="panel-surface" data-key="c-${c.id}">
    <div class="telemetry-strip">
      <div class="tele-cell"><span class="tele-label">持续连通</span><span class="tele-val tabular"><span class="dot ${dot(c.health.tone)}"></span>${t?.downSince ? `已断开 ${lasted((now - t.downSince) / 1000)}` : t && on ? lasted((now - t.since) / 1000) : c.health.word}</span></div>
      <div class="tele-cell"><span class="tele-label">上次收到消息</span><span class="tele-val tabular">${t?.lastAt ? ago(t.lastAt, now) : '—'}</span></div>
      <div class="tele-cell"><span class="tele-label">近 24 小时断开</span><span class="tele-val tabular">${t ? `${t.downTimes} 次${t.downTimes ? ` · 共 ${lasted(t.downSeconds)}` : ''}` : '—'}</span></div>
      <div class="tele-cell"><span class="tele-label">分享给同事</span><span class="tele-val">${c.named && html`<button class="id-inline accent" data-act="copy" data-text="${forColleague(c.robotName)}" data-tip="复制一段话给同事，说明怎么找到机器人和拉进群">${ICONS.share}<span>复制给同事</span></button>`}${c.robotId && html`<button class="id-inline mono" data-act="copy" data-text="${c.robotId}" data-tip="复制机器人 ID：${c.robotId}">${ICONS.copy}<span>${c.robotId}</span></button>`}</span></div>
    </div>
    ${!c.ownerName && html`<div class="section-block" data-key="owner"><div class="scope-confirm-card"><div class="scope-confirm-top"><div class="scope-confirm-icon">${ICONS.webAlert}</div><div><div class="scope-confirm-title">还不知道谁是主人</div>
      <div class="scope-confirm-text">${t?.code ? `请用你自己的钉钉，私聊这个机器人，把下面这句发给它。${when(t.code.until, now)} 以前有效，只能用一次。` : '用你自己的钉钉，把一句口令私聊发给这个机器人，它就认得你了。'}</div></div></div>
      <div class="scope-confirm-bar">${t?.code ? html`<span class="owner-code">${t.code.code}</span>` : html`<span></span>`}<div class="row">${t?.code && html`<button class="btn btn-secondary btn-sm" data-act="copy" data-text="${t.code.code}">${ICONS.copy}<span>复制</span></button>`}<button class="btn ${t?.code ? 'btn-ghost' : 'btn-primary'} btn-sm" data-act="code" data-c="${c.id}">${t?.code ? '换一句' : '给我口令'}</button></div></div></div></div>`}
    ${c.reach && reachRow(c.id, c.reach)}
    <div class="section-block" data-key="files"><div class="block-head ${c.files !== 'list' && 'flush'}"><div class="block-title"><span>谁可以让它发文件</span>${help('只能发这个 bot 自己文件夹里的文件')}</div>${seg('files', c.files, [['owner', '只有主人'], ['list', '主人和名单里的人']], '谁可以让它发文件')}</div>
      ${c.files === 'list' && people(c, now)}</div></section>`
}
/** 钉钉那边的可见范围，只看不改。 @param {string} id @param {import('../protocol').Reach} r */
const reachRow = (id, r) => html`<div class="section-block" data-key="reach"><div class="reach-line"><div class="reach-text"><span class="reach-title">钉钉里谁能搜到它：</span>${help('它用的是这台电脑上你本人的钉钉登录。别人来问时，插件会提醒 bot 不替别人查你的消息、邮件、日程，但只是提醒，拦不住。')} <span class="reach-value">${r.value}</span></div><button type="button" class="btn btn-ghost btn-sm" data-act="reach" data-c="${id}" aria-busy="${String(r.busy)}" ${r.busy && 'disabled'}>${r.busy ? html`<span class="spinner"></span>` : ICONS.refresh}<span>刷新</span></button></div>
      ${r.note && html`<div class="reach-note">${r.note}</div>`}
      <div class="reach-small">搜得到它的人发消息它都会理；别人要批的事会进你的事项。</div></div>`
/** 这一页用不了了。版本号照样写着，来问的人说得出是哪一版。 @param {string} version */
export const gone = (version) => html`<div class="gone"><div class="brand-lockup"><div class="brand-mark">${ICONS.brand}</div><span class="brand-line"><span class="brand-name">钉钉设置</span>${versionOf(version)}</span></div><div>请从 Orca 的钉钉面板重新打开</div></div>`
/** 名单。人只能从来找过它的人里加，因为只有钉钉给的编号才算数。 @param {Connection} c @param {number} now */
function people(c, now) {
  const fresh = (c.live?.strangers ?? []).filter((p) => !c.list.some((x) => x.key === p.key)), face = (/** @type {string} */ n) => html`<span class="mini-avatar">${[...n].at(-1)}</span><span class="person-name">${n}</span>`
  return html`<div class="roster-grid" data-key="people">
    <div class="roster-col"><div class="roster-col-head"><span>已在名单里</span><span class="tabular">${c.list.length} 人</span></div><div class="person-list">${c.list.length ? c.list.map((p) => html`<div class="person-row" data-key="${p.key}"><div class="person-info">${face(p.name)}</div><button class="btn btn-ghost btn-sm quiet" data-act="person-out" data-c="${c.id}" data-id="${p.key}">${ICONS.webClose}<span>移除</span></button></div>`) : html`<div class="empty-inline">名单还是空的，从右侧点一下加入</div>`}</div></div>
    <div class="roster-col"><div class="roster-col-head"><span class="head-line">最近来找过它的人${help('为了确认身份准确，不支持手填。请对方先在钉钉里给机器人发一句话，名字就会出现在这里')}</span><span class="tabular">${fresh.length} 人</span></div><div class="person-list">${fresh.length ? fresh.map((p) => html`<div class="person-row" data-key="${p.key}"><div class="person-info">${face(p.name)}<span class="person-meta tabular">${ago(p.at, now)}</span></div><button class="btn btn-secondary btn-sm" data-act="person-in" data-c="${c.id}" data-id="${p.key}">${ICONS.plus}<span>加入</span></button></div>`) : html`<div class="empty-inline">最近没有其他人找过它</div>`}</div></div></div>`
}
/** @param {State} s @param {Ui} ui */
function manual(s, ui) {
  const free = s.rows.filter((r) => !r.gone && (!r.connection || r.connection.health.act === 'reconnect'))
  return html`<div class="manual-disclosure" data-key="manual"><button type="button" class="manual-trigger" data-act="manual" aria-expanded="${String(ui.manual)}"><span>已有机器人 ID 和密钥？手动连接</span><span class="flip ${ui.manual && 'up'}">${ICONS.chevron}</span></button>
    ${ui.manual && html`<div class="manual-panel"><div class="manual-grid">
      <div class="field-group"><label class="field-label" for="m-bot">本机 bot</label><select class="select-input" id="m-bot">${free.map((r) => html`<option value="${r.botId}">${r.botName}</option>`)}</select></div>
      <div class="field-group"><label class="field-label" for="m-id">机器人 ID</label><input class="text-input" id="m-id" type="text" placeholder="粘贴机器人 ID" autocomplete="off" spellcheck="false"></div>
      <div class="field-group"><label class="field-label" for="m-key">密钥</label><div class="secret-wrap"><input class="text-input" id="m-key" type="${ui.eye ? 'text' : 'password'}" placeholder="粘贴机器人密钥" autocomplete="new-password" spellcheck="false"><button type="button" class="secret-eye" data-act="eye" aria-label="${ui.eye ? '隐藏' : '显示'}密钥" data-tip="${ui.eye ? '隐藏' : '显示'}">${ICONS.eye}</button></div></div></div>
      <div class="manual-foot"><span class="hint">一般情况请在侧边栏直接扫码连接，无需填写</span><div class="row">${s.spare.map((x) => html`<button type="button" class="btn btn-secondary btn-sm" data-act="spare" data-id="${x.id}">用以前存好的「${x.robotName}」</button>`)}<button type="button" class="btn btn-ghost btn-sm" data-act="manual">收起</button><button type="button" class="btn btn-primary btn-sm" data-act="join" ${!free.length && 'disabled'}>连接</button></div></div></div>`}</div>`
}
/** @param {BotRow[]} bots @param {string} at */
const options = (bots, at) => bots.map((r) => html`<option value="${r.botId}" ${r.botId === at && 'selected'}>${r.botName}</option>`)
/** 三张模式卡，下面是交给哪个 bot、要不要开全自动的确认。停了的、升级来的、没登录的，最上面有一条说清楚，能当场处理。
 * 每个开关写的都是后台真实的情况。想开着却没开成的，开关停在开的那一边，点一下就关掉。 @param {State} s @param {Ui} ui @param {number} now */
function events(s, ui, now) {
  const m = modeOf(s, ui.pick), on = m.at === 'copilot' || m.at === 'auto' || m.none || m.auth, auto = m.mode === 'auto', many = several(s), taking = many ? s.companies.filter((c) => c.watch && !c.expired) : [], one = taking.find((c) => c.key === ui.of) ?? taking[0], events = one ? one.events : s.events, count = events.filter((e) => e.status === 'on').length, bad = events.filter((e) => e.status === 'failed').length, name = m.bots.find((r) => r.botId === m.pick)?.botName ?? ''
  const pick = (/** @type {string} */ label, /** @type {BotRow[]} */ bots) => html`<select class="select-input select-sm" data-in="pick" aria-label="${label}">${options(bots, m.pick)}</select>`
  const go = (/** @type {string} */ text, /** @type {string} */ v, kind = 'ghost', bot = '') => html`<button type="button" class="btn btn-${kind} btn-sm" data-act="mode" data-v="${v}" data-bot="${bot}">${text}</button>`
  const bar = (/** @type {string} */ kind, /** @type {unknown} */ icon, /** @type {string} */ title, /** @type {string} */ desc, /** @type {unknown} */ right) => html`<div class="state-banner ${kind}" role="status" data-key="bar-${m.at}"><div class="state-banner-left"><div class="state-banner-icon">${icon}</div><div><div class="state-banner-title">${title}</div>${desc && html`<div class="state-banner-desc">${desc}</div>`}</div></div><div class="state-banner-controls">${right}</div></div>`
  const top = m.at === 'login' ? bar('', ICONS.webLock, '请先登录钉钉', '在 Orca 右侧「钉钉」面板扫码登录后，即可选择个人事件模式。', html`<button type="button" class="btn btn-secondary btn-sm" data-act="to-login">去侧边栏登录</button>`)
    : m.at === 'choose' ? bar('warn', ICONS.webAlert, '个人事件已升级，请选一个本机 bot', `之前开着的 ${m.halt?.n} 项事件已先暂停，选好交给哪个 bot 后立即恢复。`, html`${m.bots.length > 0 && html`${pick('选择本机 bot', m.bots)}${go('按副驾驶继续', 'copilot', 'primary', m.pick)}`}${go('先用静默', 'off')}`)
      : m.none ? bar('danger', ICONS.webAlert, stopped(m), '', html`${go('切回副驾驶', 'copilot', 'secondary')}${go('回到静默', 'off')}`)
        : m.auth ? bar('danger', ICONS.webAlert, stopped(m), m.halt?.why === 'auth' ? '现在只提醒你，不会代你发消息。点「重试」会打开授权网页，授权好了再点一次。' : m.halt?.why === 'self' ? '现在只提醒你，不会代你发消息。认准了会自己恢复。' : '现在只提醒你，不会代你发消息。请找公司的钉钉管理员处理。', html`${go('重试', 'auto', 'primary', s.modeBot?.id ?? '')}${go('切回副驾驶', 'copilot', 'secondary')}${go('回到静默', 'off')}`)
        : m.at === 'stop' ? bar('danger', ICONS.webAlert, stopped(m), auto ? '目前不会代你发消息或办事。换一个本机 bot 可继续，或先回到「静默」。' : '换一个本机 bot 可立即恢复，或先切回「静默」。', html`${m.others.length > 0 && html`${pick('改选其他本机 bot', m.others)}${go('换它继续', m.mode, 'primary', m.pick)}`}${go('回到静默', 'off')}`)
          : m.at === 'auto' ? html`<div class="auto-banner" role="status" data-key="bar-auto"><div class="auto-banner-left"><span class="dot dot-warn dot-pulse"></span><div><span class="auto-banner-title">全自动运行中</span><span class="auto-banner-sub"> · 由「${m.name}」代你处理钉钉消息和事务</span></div></div><div class="auto-banner-actions">${go('切回副驾驶', 'copilot', 'secondary')}${go('回到静默', 'off')}</div></div>` : ''
  const cards = MODES.map(([id, title, scene, , desc, icon]) => { const dis = m.at === 'login' || (id !== 'off' && !m.bots.length), cur = !dis && m.at !== 'choose' && m.mode === id, cls = cur ? (m.at === 'stop' ? 'is-paused-err' : id === 'auto' ? 'active-auto' : 'active') : id === 'auto' && ui.sure ? 'is-pending' : ''
    return html`<button type="button" class="mode-card ${cls}" role="radio" aria-checked="${String(cur)}" data-act="${id === 'auto' ? 'sure' : 'mode'}" data-v="${id}" data-bot="${id === 'off' ? '' : m.pick}" ${dis && 'disabled'}><span class="mode-card-top"><span class="mode-card-head"><span class="mode-icon">${ICONS[icon]}</span><span class="mode-name">${title}</span><span class="mode-scene">${scene}</span></span><span class="mode-radio" aria-hidden="true"></span></span><span class="mode-desc">${desc}</span></button>` })
  const foot = m.at === 'login' ? '' : !m.bots.length ? html`<div class="bot-assign-bar" data-key="none"><div class="bot-assign-left"><span class="dot dot-warn"></span><span class="no-bot"><strong>这台电脑上还没有 bot</strong>，在 Orca 左侧新建一个后即可开启副驾驶或全自动。</span></div><button type="button" class="btn btn-secondary btn-sm" data-act="retry">${ICONS.refresh}<span>重新检查</span></button></div>`
    : ui.sure ? html`<div class="scope-confirm-card" role="alert" data-key="sure"><div class="scope-confirm-top"><div class="scope-confirm-icon">${ICONS.webAlert}</div><div><div class="scope-confirm-title">开启「全自动」前请确认</div><div class="scope-confirm-text">「${name}」会以你的名义在钉钉里给别人发消息、办事。</div></div></div>
        <div class="scope-confirm-bar"><div class="confirm-left"><label class="pick-label"><span>交给 bot</span>${pick('交给 bot', m.bots)}</label><label class="check-label"><input type="checkbox" data-in="ack"><span>我已了解，确认由它代我处理</span></label></div><div class="row"><button type="button" class="btn btn-ghost btn-sm" data-act="unsure">取消</button><button type="button" class="btn btn-primary btn-sm" data-act="mode" data-v="auto" data-bot="${m.pick}" ${!ui.ack && 'disabled'}>确认开启全自动</button></div></div></div>`
      : on ? html`<div class="bot-assign-bar" data-key="bot"><div class="bot-assign-left"><span class="bot-assign-label">交给本机 bot</span><select class="select-input select-sm" data-in="swap" aria-label="选择负责处理个人事件的本机 bot">${options(m.bots, s.modeBot?.id ?? '')}</select></div>${m.at === 'copilot' && go('回到静默', 'off')}</div>` : ''
  return html`${head('个人事件', '选择平时、工作或假期如何处理发给你本人的钉钉消息与提醒')}${top}
    <section class="panel-surface mode-panel ${m.at === 'login' && 'is-disabled'}" data-key="mode"><div class="mode-grid" role="radiogroup" aria-label="个人事件模式">${cards}</div>${foot}${!s.ai.on && m.at !== 'login' && m.bots.length > 0 && html`<div class="bot-assign-bar skill-bar" data-key="skill"><span>${NEED_SKILL}</span><button type="button" class="btn btn-secondary btn-sm" data-act="ai" data-v="on">安装</button></div>`}${many && on && switches(s)}</section>
    ${m.at === 'off' && html`<div class="events-secondary" data-key="quiet"><div class="quiet-summary"><span>当前处于「静默」模式，不监听任何事件、不占后台内存。</span></div></div>`}
    ${on && many && !one && html`<div class="events-secondary" data-key="none-on"><div class="quiet-summary"><span>当前没有开启任何公司的提醒开关，打开上方至少一家即可开始接收。</span></div></div>`}
    ${on && (!many || one) && html`<div class="events-secondary" data-key="rows"><div class="secondary-head"><div class="secondary-title"><span>各类事件状态${many && taking.length === 1 && ` · ${one?.org}`}</span>${taking.length > 1 && html`<div class="seg" role="radiogroup" aria-label="按公司查看事件状态">${taking.map((c) => html`<button type="button" class="seg-btn ${c === one && 'active'}" role="radio" aria-checked="${String(c === one)}" data-act="see" data-id="${c.key}"><span class="dot ${c.state === 'stopped' ? 'dot-warn' : 'dot-ok'}"></span><span>${c.org}</span></button>`)}</div>`}${help(`开启副驾驶或全自动后默认全开，一般不用改；不需要哪项可单独关掉${many ? '，几家公司一起关' : ''}`)}</div><div class="secondary-badges">${bad > 0 && html`<span class="status-pill danger tabular">${bad} 项没开成</span>`}<span class="status-pill ${count ? 'ok' : 'muted'} tabular">正常 ${count} / ${events.length}</span></div></div>
    <section class="panel-surface event-list" data-key="list">${EVENTS.map(([id, name, desc]) => { const e = events.find((x) => x.id === id), at = e?.status ?? 'off', up = at === 'on' || (at === 'failed' && !!e?.on); return html`<div class="event-row ${at === 'on' && 'is-on'} ${at === 'failed' && 'is-failed'}" data-key="${id}"><div class="event-info"><div class="event-icon">${ICONS[id]}</div><div><div class="event-name">${name}</div><div class="event-desc">${desc}</div>${at === 'failed' && html`<div class="event-fail-reason">${ICONS.alert}<span>${e?.why}</span></div>`}</div></div>
      <div class="event-status-col">${at === 'on' ? html`<span class="status-pill ok"><span class="dot dot-ok"></span>正常接收</span>` : at === 'opening' ? html`<span class="status-pill accent"><span class="spinner"></span>正在打开…</span>` : at === 'failed' ? html`<span class="status-pill danger"><span class="dot dot-danger"></span>没开成</span><button type="button" class="btn btn-secondary btn-sm" data-act="event" data-id="${id}" data-v="on">${ICONS.refresh}<span>重试</span></button>` : html`<span class="status-pill muted"><span class="dot dot-muted"></span>已关闭</span>`}</div>
      <div class="event-time tabular"><span class="time-label">最近收到</span>${e?.lastAt ? ago(e.lastAt, now) : '—'}</div><button type="button" class="switch ${up ? 'on' : at === 'opening' && 'pending'}" role="switch" aria-checked="${String(up)}" aria-busy="${String(at === 'opening')}" aria-label="${name}" data-act="event" data-id="${id}" data-v="${up ? 'off' : at === 'opening' ? '' : 'on'}"></button></div>` })}</section></div>`}`
}
/** 登录着几家时，哪几家的提醒要收。默认都收，每家一个开关。 @param {State} s */
function switches(s) {
  const n = s.companies.filter((c) => c.watch && !c.expired && c.state !== 'stopped').length, all = s.companies.length
  return html`<div class="org-switches-block" data-key="orgs"><div class="org-switches-head"><span class="org-switches-title"><span>接收提醒的公司</span>${help('已登录的公司默认都收，提醒里会写明是哪家公司；不需要哪家可单独关掉')}</span><span class="status-pill ${n ? 'ok' : 'muted'} tabular">${n === all ? '默认全收' : '接收中'} · ${n} / ${all} 家</span></div>
    <div class="org-switch-grid">${s.companies.map((c) => { const down = c.state === 'stopped' && !c.expired
      const meta = c.expired ? html`<span class="org-switch-meta danger">登录已过期 · 别家不受影响</span>` : down ? html`<span class="org-switch-meta warn">提醒停了：${c.why}</span>` : !c.watch ? html`<span class="org-switch-meta">不收这家提醒</span>` : c.state === 'opening' ? html`<span class="org-switch-meta">正在打开…</span>` : c.why ? html`<span class="org-switch-meta warn">${c.why}</span>` : html`<span class="org-switch-meta">正常接收提醒</span>`
      return html`<div class="org-switch-row ${c.expired ? 'is-expired' : down ? 'is-stopped' : c.watch ? 'is-on' : 'is-off'}" data-key="${c.key}"><div class="org-switch-info"><div class="org-switch-name"><span class="dot ${c.expired ? 'dot-danger' : down ? 'dot-warn' : c.watch ? 'dot-ok' : 'dot-muted'}"></span><span>${c.org}</span>${c.current && html`<span class="default-tag">默认</span>`}${c.quiet && c.watch && !c.expired && !down && html`<button type="button" class="quiet-tag" data-act="sure" data-tip="${quietTip(c)}">只提醒</button>`}</div>${meta}</div>
        <div class="org-switch-ctrl">${c.expired ? html`<button type="button" class="btn btn-primary btn-sm" data-act="relogin">重新登录</button>` : html`${c.act === 'retry' && c.watch && html`<button type="button" class="btn btn-secondary btn-sm" data-act="company-retry" data-id="${c.key}">${ICONS.refresh}<span>重试</span></button>`}<button type="button" class="switch ${c.watch && 'on'}" role="switch" aria-checked="${String(c.watch)}" aria-label="接收${c.org}的提醒" data-act="watch" data-id="${c.key}" data-v="${c.watch ? 'off' : 'on'}"></button>`}</div></div>` })}</div></div>`
}
/** 给 AI 的技能：装、移除，和会放到哪。 @param {State} s */
function skills(s) {
  const a = s.ai, busy = a.busy && html`<span class="spinner"></span>`
  return html`<section class="panel-surface own-card" data-key="ai"><div class="own-row"><div class="own-info"><div class="pref-label-wrap"><span class="pref-label">AI 技能</span>${a.on && !a.busy && html`<span class="status-pill ${a.bad.length ? 'warning' : 'ok'}">${a.bad.length ? '没装全' : '已安装'}</span>`}</div><p class="own-desc">教本机的 AI 怎么用钉钉</p></div>
      <div class="row">${busy}${a.on ? html`${a.bad.length > 0 && html`<button type="button" class="btn btn-secondary btn-sm" data-act="ai" data-v="on" ${a.busy && 'disabled'}>重试</button>`}<button type="button" class="btn btn-secondary btn-sm" data-act="ai" data-v="off" ${a.busy && 'disabled'}>移除</button>` : html`<button type="button" class="btn btn-primary btn-sm" data-act="ai" data-v="on" ${a.busy && 'disabled'}>安装</button>`}</div></div>
    ${a.bad.map((x) => html`<p class="own-note danger">${x.path}：${x.why}</p>`)}${a.on && a.noDws && html`<p class="own-note">dingtalk- 开头的，等有了 dws 再装</p>`}${a.kept.length > 0 && html`<p class="own-note">已有同名的，没有动：${a.kept.join('、')}</p>`}
    <ul class="own-paths" tabindex="0" aria-label="放到这些位置">${a.where.flatMap((w) => w.names.map((n) => html`<li>${w.dir}${w.dir.includes('\\') ? '\\' : '/'}<wbr>${n}</li>`))}</ul></section>`
}
/** 插件放的 dws，能删。没放过就没有这一块。 @param {State} s @param {Ui} ui */
function tools(s, ui) {
  const all = /** @type {const} */ ([['mine', 'dws', '钉钉官方工具，插件下载的', s.tool.mine], ['old', '旧版下载的 dws', '现在不往这里放了', s.tool.old]]).filter((x) => x[3]); if (!all.length) return ''
  return html`<section class="panel-surface own-card" data-key="tools">${all.map(([id, name, desc, d]) => html`<div class="own-row" data-key="${id}"><div class="own-info"><div class="pref-label-wrap"><span class="pref-label">${name}</span></div><p class="own-desc">${desc}</p><p class="own-path">${d?.place}</p></div><button type="button" class="btn btn-danger-outline btn-sm" data-act="tool" data-id="${id}" ${ui.cutting === id && 'disabled'}>${id === 'mine' ? '移除' : '删除'}</button></div>
    ${ui.cutting === id && html`<div class="leave-strip" role="alert"><span>${d?.used ? '正在用的就是它，删掉后要重新下载才能用钉钉' : '删掉这份 dws？现在用的不是它'}</span><div class="row"><button type="button" class="btn btn-ghost btn-sm" data-act="tool">取消</button><button type="button" class="btn btn-danger btn-sm" data-act="tool-cut" data-id="${id}">确认删除</button></div></div>`}`)}</section>`
}
/** @param {State} s @param {FieldView[]} fields @param {Ui} ui */
function preferences(s, fields, ui) {
  const now = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s.options))
  return html`${head('其他设置', '都有默认值，不改也能用')}${skills(s)}${tools(s, ui)}
    <section class="panel-surface">${fields.map((f) => html`<div class="pref-row"><div class="pref-label-wrap"><span class="pref-label">${f.label}</span>${f.note && help(f.note)}<span class="pref-default tabular">默认 ${f.def}</span></div><label class="num-field"><input type="number" min="${f.min}" max="${f.max}" value="${now[f.key]}" data-in="pref" data-pref="${f.key}" aria-label="${f.label}"><span class="num-unit">${f.unit}</span></label></div>`)}
      <div class="pref-footer"><button class="btn btn-ghost btn-sm" data-act="defaults">恢复默认</button><button class="btn btn-primary btn-sm" data-act="prefs" ${!ui.dirty && 'disabled'}>保存修改</button></div></section>`
}
/** @param {State} s @param {Ui} ui @param {number} now */
function problems(s, ui, now) {
  const shown = s.issues.filter((i) => ui.filter === 'all' || (ui.filter === 'open') === !i.endAt)
  const act = (/** @type {State['issues'][number]} */ i) => i.endAt || !i.act ? '' : i.act === 'reconnect' ? html`<button class="btn btn-secondary btn-sm" data-act="to-panel">去侧边栏重连</button>` : i.act === 'login' ? '' : i.act === 'events' ? html`<button class="btn btn-secondary btn-sm" data-act="tab" data-id="events">去个人事件重试</button>` : i.act === 'retry' ? html`<button class="btn btn-secondary btn-sm" data-act="retry">立即重试</button>` : html`<button class="btn btn-secondary btn-sm" data-act="bot" data-id="${i.id}">设置</button>`
  return html`${head('最近问题', '查看连接异常记录与恢复情况', html`<div class="row">${seg('filter', ui.filter, [['all', '全部'], ['open', '待处理'], ['done', '已恢复']], '筛选')}<button class="btn btn-ghost btn-sm" data-act="clear">清空已恢复</button></div>`)}
    <section class="panel-surface">${shown.length ? shown.map((i) => html`<div class="issue-row" data-key="${i.key}-${i.at}"><div class="issue-left"><span class="dot ${i.endAt ? 'dot-muted' : `dot-${i.level}`}"></span><div class="issue-body"><div class="issue-head"><span class="issue-source">${i.source}</span><span class="status-pill ${i.endAt ? 'muted' : i.level}">${i.endAt && !i.told ? '已恢复' : i.badge}</span><span class="issue-time tabular">${when(i.at, now)}</span></div><span class="issue-msg">${i.msg}</span></div></div>${act(i)}</div>`) : html`<div class="empty-inline big">暂无相关记录</div>`}</section>`
}
/** 登录着的人的头像：名字最后一个字。 @param {State} s @param {string} size */
const face = (s, size = '') => (s.login.who ? html`<div class="avatar ${size}">${[...s.login.who.name].at(-1)}<span class="avatar-dot ${s.companies.some((c) => c.expired) && 'danger'}"></span></div>` : html`<div class="avatar ${size} none">${ICONS.user}</div>`)
/** 登录着几家时，一家一行。 @param {State} s @param {Ui} ui */
const accounts = (s, ui) => html`<section class="panel-surface accounts-card"><div class="accounts-card-head"><span class="accounts-card-title"><span>已登录的钉钉公司</span><span class="status-pill muted tabular">${s.companies.length} 家</span>${help('本机所有 bot 共用这些登录；AI 没指定哪家时用「默认」那家')}</span><button type="button" class="btn btn-secondary btn-sm" data-act="add">${ICONS.plus}<span>登录另一家公司</span></button></div>
  ${s.companies.map((/** @type {Company} */ c) => { const asking = ui.leaving && ui.of === c.key; return html`<div class="account-org-row ${c.expired && 'is-expired'}" data-key="${c.key}"><div class="account-org-top"><div class="account-org-left"><div class="avatar avatar-md">${[...c.org][0]}<span class="avatar-dot ${c.expired && 'danger'}"></span></div><div><div class="row"><span class="account-name">${c.org}</span><span class="status-pill ${c.expired ? 'danger' : 'ok'}">${c.expired ? '登录过期' : '在线'}</span>${c.current && html`<span class="default-tag" data-tip="AI 没说是哪家公司时，默认用这家">默认</span>`}</div><div class="account-sub">${c.name}${c.expired && ' · 登录已过期，别家不受影响'}</div></div></div>
    <div class="row">${c.expired && html`<button type="button" class="btn btn-primary btn-sm" data-act="relogin">重新登录</button>`}${!c.current && html`<button type="button" class="btn btn-secondary btn-sm" data-act="prefer" data-id="${c.key}">设为默认</button>`}<button type="button" class="btn btn-danger-outline btn-sm" data-act="leave" data-id="${c.key}" ${asking && 'disabled'}>只退出这家</button></div></div>
    ${asking && html`<div class="leave-strip" role="alert"><span>${leaveAsk(s, c.key)}</span><div class="row"><button class="btn btn-ghost btn-sm" data-act="leave">取消</button><button class="btn btn-danger btn-sm" data-act="login-out" data-id="${c.key}">确认退出</button></div></div>`}</div>` })}</section>`
/** @param {State} s @param {Ui} ui */
function account(s, ui) {
  const w = s.login.who
  return html`${several(s) ? html`${head('账号与数据', '管理已登录的钉钉公司，或清理本机数据')}${accounts(s, ui)}` : html`${head('账号与数据', '管理当前登录的钉钉账号或清理本机数据')}
    <section class="panel-surface account-card"><div class="account-card-left">${face(s, 'avatar-lg')}${w ? html`<div><div class="row"><span class="account-name">${w.name}</span><span class="status-pill ok">在线</span><span class="status-pill muted">本机 bot 共用</span></div><div class="account-sub">${w.org}</div></div>` : html`<div class="row"><span class="account-name">钉钉登录</span>${s.login.checked && html`<span class="status-pill muted">${NONE}</span>`}</div>`}</div>
      ${w && html`<div class="row"><button class="btn btn-secondary btn-sm" data-act="add">${ICONS.plus}<span>登录另一家公司</span></button><button class="btn btn-danger-outline btn-sm" data-act="leave" ${ui.leaving && 'disabled'}>退出登录</button></div>`}
      ${w && ui.leaving && html`<div class="leave-strip" role="alert"><span>${leaveAsk(s, '')}</span><div class="row"><button class="btn btn-ghost btn-sm" data-act="leave">取消</button><button class="btn btn-danger btn-sm" data-act="login-out">确认退出</button></div></div>`}</section>`}
    <section class="danger-zone"><div><h2 class="danger-title">删除全部设置和记录</h2><p class="danger-desc">清空所有机器人连接、设置、本机消息记录与附件；不会删除钉钉里的机器人。</p></div><div class="row">${s.root && help(`设置、消息记录、附件和日志存在 ${s.root}；${s.personal && `个人事件存在 ${s.personal}；`}机器人的密钥存在系统密码库里`)}<button class="btn btn-danger-outline btn-sm" data-act="wipe">删除全部设置和记录</button></div></section>`
}
/** 删除前再问一次。收到的个人事件单独勾，不勾就留着。 @param {State} s @param {boolean} agreed */
export function wipeAsk(s, agreed) {
  const n = linkedOf(s).length
  return html`<div class="dialog-body"><h2 class="dialog-title">${ICONS.webAlert}删除全部设置和记录？</h2>
    <ul class="dialog-list">${n > 0 && html`<li>断开并清空本机全部 ${n} 个机器人连接</li>`}<li>清空个人事件订阅与消息限制设置</li><li>删除本机保存的消息记录、附件和日志</li>${s.ai.on && html`<li>移除 AI 技能</li>`}</ul>
    <p class="dialog-note">钉钉里的机器人不会被删除，如不再需要请到钉钉后台移除。</p>${s.personal && html`<label class="check-label" data-key="personal"><input type="checkbox" id="wipe-personal"><span>同时删除已保存的个人事件</span></label>`}<label class="check-label" data-key="sure"><input type="checkbox" data-in="wipe"><span>我知道删掉后无法恢复</span></label></div>
    <div class="dialog-foot"><button class="btn btn-secondary btn-sm" data-act="wipe-no">取消</button><button class="btn btn-danger btn-sm" data-act="wipe-yes" ${!agreed && 'disabled'}>确认全部删除</button></div>`
}
