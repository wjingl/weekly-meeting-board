/* 主界面：本周会议安排（公开只读 + 登录后编辑 + 历史回溯 + 修订记录） */
import API from './api.js?v=10';
import { ICON, toast, openModal, closeModal, openDrawer, confirmDialog, ls,
         mondayOf, fmt, parseDate, esc, initTheme, getTheme, toggleTheme, themeIcon } from './ui.js?v=10';
import { openEntryForm, openEntryDetail } from './edit.js?v=14';
import { openTransfer } from './transfer.js?v=11';
import { openPaperExport, openCsvImport, openJsonImport } from './paper.js?v=18';
import { openPdfViewer, closePdfViewer } from './viewer.js?v=3';
import { t, copyEsc, getCopy, copyReady } from './copy.js?v=2';

const $ = (id) => document.getElementById(id);
const state = {
  meta: null, week: null, weekId: null,
  editing: false, editable: false, polling: null,
};
let noteDirty = false;                 // 备注/制表人输入框是否有未保存修改
const expandedDays = new Set();        // 手机端手风琴已展开的星期（轮询重渲染时保留）

const DAY_KEYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
let currentCopy = getCopy();
const copyText = (key, vars = {}, fallback = '') => copyEsc(t(key, vars, fallback));
const copyPlain = (key, vars = {}, fallback = '') => t(key, vars, fallback);
const PERIODS = [
  { key: 'am', nameKey: 'home.period_am', icon: ICON.sunBold, cls: 'period-am' },
  { key: 'pm', nameKey: 'home.period_pm', icon: ICON.moon, cls: 'period-pm' },
];

/* ---------------- 初始化 ---------------- */
async function init() {
  await copyReady;
  currentCopy = getCopy();
  window.addEventListener('copychange', () => {
    currentCopy = getCopy();
    if (state.week) render();
  });
  initTheme();
  applyPureMode();
  bindTopbar();
  bindAuth();
  bindTheme();
  bindTransfer();
  bindExports();
  bindViewControls();
  bindPdfViewer();
  try { state.meta = await API.get('/api/meta'); } catch { toast(copyText('home.service_unavailable', {}, '服务不可用'), 'err'); }
  const param = new URLSearchParams(location.search).get('w');
  if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) await loadWeek(param);
  else await loadWeek(state.meta?.current_week_start || fmt(mondayOf(new Date())));
  startPolling();
  // 视口在手机/桌面间切换时重绘（表格布局不同）
  let lastMobile = isMobile();
  window.addEventListener('resize', () => {
    const m = isMobile();
    if (m !== lastMobile) { lastMobile = m; if (state.week) render(); }
  });
}

/* 导出区：纸质汇表 PDF / 导入 CSV（按钮绑定；导入需登录） */
function bindExports() {
  $('btn-export-pdf').onclick = () => { if (state.week) openPaperExport(state.week); };
  $('btn-import-csv').onclick = () => { if (state.week) openCsvImport(state.week.id); };
  $('btn-import-json').onclick = () => openJsonImport();
}

/* 全屏 PDF 查看器（图片查看器式）：快捷查看 + 关闭按钮 + Esc 退出 */
function bindPdfViewer() {
  $('btn-pdf-view').onclick = () => {
    if (state.week) openPdfViewer(`/api/export/weeks/${state.weekId}.pdf`, copyPlain('home.pdf_view_title', {}, '纸质汇表 · 全屏查看'));
  };
  $('pdf-close').onclick = closePdfViewer;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('pdf-viewer').hidden) closePdfViewer();
  });
}

function bindTheme() {
  const btn = $('btn-theme');
  const renderIcon = () => { btn.innerHTML = themeIcon(); btn.title = getTheme() === 'dark' ? '切换到浅色模式' : '切换到深色模式'; };
  renderIcon();
  window.addEventListener('themechange', renderIcon);
  btn.onclick = toggleTheme;
}

function bindTopbar() {
  $('btn-prev').onclick = () => stepWeek(-7);
  $('btn-next').onclick = () => stepWeek(7);
  $('btn-today').onclick = async () => {
    if (await confirmLeaveDirty()) loadWeek(state.meta?.current_week_start || fmt(mondayOf(new Date())));
  };
  $('btn-edit').onclick = () => state.editing ? exitEdit() : enterEdit();
}

/* 编辑态下若备注/制表人未保存，切换周/退出前先确认（避免静默丢失输入） */
async function confirmLeaveDirty() {
  if (state.editing && noteDirty) {
    return await confirmDialog(copyText('home.dirty_confirm', {}, '当前有未保存的备注/制表人修改，离开将丢失。是否放弃修改并继续？'),
                               { okText: '放弃修改', danger: true });
  }
  return true;
}

function bindAuth() {
  const btn = $('btn-login');
  btn.onclick = async () => {
    if (API.user()) { await API.logout(); toast(copyText('home.logout_done', {}, '已退出登录')); return; }
    const bd = openModal(copyText('home.login_title', {}, '登录后编辑'),
      `<div class="form-item" style="margin-bottom:12px"><label>${copyText('home.username_label', {}, '用户名')}</label>
         <input id="lg-user" class="field" autocomplete="username"></div>
       <div class="form-item"><label>${copyText('home.password_label', {}, '密码')}</label>
         <input id="lg-pass" class="field" type="password" autocomplete="current-password"></div>
       <div class="hint">${copyText('home.login_hint', {}, '仅制表人员需要登录；查看本周安排无需登录。')}</div>`,
      `<button class="btn" data-cancel>取消</button>
       <button class="btn primary" data-ok>${ICON.lock} 登录</button>`);
    bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
    const doLogin = async () => {
      try {
        await API.login($('lg-user').value.trim(), $('lg-pass').value);
        toast(copyText('home.login_success', {}, '登录成功')); closeModal(bd); renderTopbar();
        await loadWeek(state.weekId, true);
      } catch (err) { toast(err.message, 'err'); }
    };
    bd.querySelector('[data-ok]').onclick = doLogin;
    bd.querySelector('#lg-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
    setTimeout(() => $('lg-user').focus(), 60);
  };
  window.addEventListener('authchange', () => {
    if (!API.user()) {
      // 令牌过期/登出：退出编辑态、重算可编辑标志，避免残留编辑控件反复 401
      state.editing = false;
      state.editable = false;
      noteDirty = false;
      renderTopbar();
      if (state.week) render();
    } else {
      renderTopbar();
    }
  });
}

function renderTopbar() {
  const u = API.user();
  const btn = $('btn-login');
  btn.innerHTML = u
    ? `${ICON.logout} ${esc(u.display_name || u.username)} · 退出`
    : `${ICON.lock} 登录`;
  btn.title = u ? '退出登录' : '登录后编辑';
  // 二维码跨网同步：仅管理员可见（收发）
  const tr = $('btn-transfer');
  tr.style.display = (u?.role === 'admin') ? '' : 'none';
  // CSV / JSON 导入：登录编辑者可用
  $('btn-import-csv').style.display = u ? '' : 'none';
  $('btn-import-json').style.display = u ? '' : 'none';
  $('btn-edit').style.display = state.editable ? '' : 'none';
  if (state.editable && !state.editing) {
    $('btn-edit').textContent = state.week?.is_current ? '编辑本周' : '编辑该周';
  }
}

/* 页面内刷新 + 纯净模式（服务端已 no-store，刷新即强刷） */
function bindViewControls() {
  $('btn-refresh').onclick = () => location.reload();
  const pureBtn = $('btn-pure');
  const updatePure = () => {
    const on = getPureMode();
    document.body.classList.toggle('pure-mode', on);
    pureBtn.classList.toggle('active', on);
    pureBtn.title = on ? '退出纯净模式' : '纯净模式（无色块）';
  };
  updatePure();
  pureBtn.onclick = () => { ls.set('mpure', getPureMode() ? '0' : '1'); updatePure(); };
}
function getPureMode() { const v = ls.get('mpure'); return v === null || v === '1'; }   // 默认简洁（纯净）显示
function applyPureMode() { if (getPureMode()) document.body.classList.add('pure-mode'); }

function bindTransfer() {
  $('btn-transfer').onclick = openTransfer;
  // 接收二维码同步成功后：重新加载元信息与周数据（含当前周矫正）
  window.addEventListener('week-imported', async () => {
    toast(copyText('home.sync_refreshing', {}, '数据已同步到服务器，正在刷新…'));
    await reloadMetaAndWeek();
  });
}

/* ---------------- 周数据加载与渲染 ---------------- */
async function loadWeek(weekId, force = false) {
  if (!weekId) return;
  if (state.weekId === weekId && !force && state.week) return;
  state.weekId = weekId;
  history.replaceState(null, '', weekId === state.meta?.current_week_start ? '/' : `/?w=${weekId}`);
  $('table-body').innerHTML = skeleton();
  try {
    state.week = await API.get(`/api/weeks/by-date/${weekId}`);
  } catch (err) {
    toast(err.message, 'err');
    // 失败时给出可重试的错误态（而非永久骨架屏），并清空可能残留的旧导出链接
    $('table-body').innerHTML = `<tr><td colspan="3"><div class="load-error">
      <p>${copyText('home.error_load_failed', { message: err.message }, '加载失败：{message}')}</p>
      <button class="btn sm primary" id="btn-load-retry">重新加载</button></div></td></tr>`;
    $('today-card').innerHTML = `<div class="today-empty">${copyText('home.load_failed', {}, '加载失败')}</div>`;
    const r = $('btn-load-retry');
    if (r) r.onclick = () => loadWeek(state.weekId, true);
    $('btn-export-json')?.removeAttribute('href');
    $('btn-export-csv')?.removeAttribute('href');
    return;
  }
  noteDirty = false;
  state.editable = !!API.user() && (state.week.is_current || state.meta?.edit_past_allowed
                                    || API.user()?.role === 'admin');
  renderTopbar();
  render();
}

function skeleton() {
  return Array.from({ length: 5 }, () =>
    `<tr><td colspan="3"><div class="skeleton" style="height:64px"></div></td></tr>`).join('');
}

function render() {
  const w = state.week;
  renderToday(w);
  renderMetaBar(w);
  renderTable(w);
  renderFlex(w);
  renderNote(w);
}

/* 今日安排（顶部卡片）：由下方整周表自动同步，无需单独编辑。
   按开会时间排序，从上到下连续排列（手机/电脑一致）。 */
function timeVal(t) { const m = String(t || '').match(/(\d{1,2})[:：点](\d{1,2})?/); return m ? (+m[1]) * 60 + (+(m[2] || 0)) : 9999; }

function renderToday(w) {
  const el = $('today-card');
  const today = state.meta?.today;
  const todayIdx = w.days.findIndex(d => d.date === today);
  if (todayIdx < 0) { el.innerHTML = ''; return; }
  const day = w.days[todayIdx];
  const list = w.entries
    .filter(e => e.day === todayIdx + 1)
    .sort((a, b) => timeVal(a.time) - timeVal(b.time) || a.seq - b.seq || a.id - b.id);
  const body = list.length
    ? `<div class="today-list">${list.map((e, i) => {
        const p = PERIODS.find(x => x.key === e.period) || PERIODS[1];
        return `<div class="today-item">
          <span class="today-period ${p.cls}">${copyText(p.nameKey)}</span>
          ${meetingCard(e, p.cls, i, true)}
        </div>`;
      }).join('')}</div>`
    : `<div class="today-empty">${copyText('home.today_empty', {}, '今日暂无会议安排')}</div>`;
  el.innerHTML = `
    <div class="today-head">
      <span class="today-title">${ICON.calendar} ${copyText('home.today_heading', { date: today, day: day.name }, '今日安排 · {date}（{day}）')}</span>
      <span class="badge-current">${copyText('home.today_badge', {}, '今天')}</span>
    </div>
    ${body}`;
}

function renderMetaBar(w) {
  const cur = state.meta?.current_week_start === w.id;
  const range = copyPlain('home.date_range', { start: w.days[0].date, end: w.days[6].date }, '{start} 至 {end}');
  $('week-range').textContent = range;
  $('btn-today').style.display = cur ? 'none' : '';
  // 面向用户的信息条：制表人/最近编辑 + 历史周只读提示（不显示矫正周功能，信任服务器时间）
  $('meta-info').innerHTML = `
    <span class="m-item">${ICON.users} ${copyText('home.prepared_by_label', {}, '制表人')}：<b>${esc(w.prepared_by || copyText('home.prepared_by_empty', {}, '（未填写）'))}</b></span>
    <span class="m-item">${ICON.clock} ${copyText('home.last_edited_label', {}, '最近编辑')}：<b>${esc(w.updated_at || '—')}</b></span>
    ${cur ? '' : `<span class="badge-ro">${copyText('home.historical_readonly', {}, '历史周 · 只读')}</span>`}`;
  $('btn-export-json').href = `/api/export/weeks/${w.id}.json`;
  $('btn-export-csv').href = `/api/export/weeks/${w.id}.csv`;
  // 正文主标题下方的日期（当前所看周的起止日期）
  const fmtD = (s) => { const [y, m, d] = String(s).split('-').map(Number); return copyPlain('home.date_display', { year: y, month: m, day: d }, '{year}年{month}月{day}日'); };
  const pd = $('page-date');
  if (pd) pd.textContent = `${fmtD(w.days[0].date)} — ${fmtD(w.days[6].date)}`;
}

async function reloadMetaAndWeek() {
  state.meta = await API.get('/api/meta');
  await loadWeek(state.meta.current_week_start, true);
  state.editable = !!API.user() && (state.week.is_current || state.meta?.edit_past_allowed
                                    || API.user()?.role === 'admin');
  renderTopbar();
}

function isMobile() { return window.matchMedia('(max-width: 640px)').matches; }

function renderTable(w) {
  if (isMobile()) return renderMobileWeek(w);
  renderDesktopTable(w);
}

function renderMobileWeek(w) {
  const today = state.meta?.today;
  const rows = w.days.map((d, i) => {
    const dayNo = i + 1;
    const isToday = d.date === today;
    const list = w.entries.filter(e => e.day === dayNo);
    const am = list.filter(e => e.period === 'am'), pm = list.filter(e => e.period === 'pm');
    const counts = copyText('home.period_counts', { am: am.length, pm: pm.length }, '上午 {am} 场 · 下午 {pm} 场');
    const cardsOf = (arr, cls) => arr.slice().sort((a, b) => a.seq - b.seq || a.id - b.id)
      .map((e, idx) => meetingCard(e, cls, idx, true)).join('');
    const body = list.length ? `
      <div class="mday-col"><span class="today-period period-am">${copyText('home.period_am', {}, '上午')}</span>
        <div class="mday-cards">${cardsOf(am, 'period-am') || `<span class="mday-none">${copyText('home.empty', {}, '无')}</span>`}</div></div>
      <div class="mday-col"><span class="today-period period-pm">${copyText('home.period_pm', {}, '下午')}</span>
        <div class="mday-cards">${cardsOf(pm, 'period-pm') || `<span class="mday-none">${copyText('home.empty', {}, '无')}</span>`}</div></div>`
      : `<div class="mday-empty">${copyText('home.no_meetings', {}, '无会议')}</div>`;
    return `<div class="mday ${isToday ? 'today' : ''} ${i >= 5 ? 'weekend' : ''} ${expandedDays.has(dayNo) ? 'open' : ''}" data-day="${dayNo}">
      <div class="mday-head" tabindex="0" role="button" aria-expanded="${expandedDays.has(dayNo) ? 'true' : 'false'}">
        <span class="mday-title">${d.name}${isToday ? `<span class="today-tag">${copyText('home.today_badge', {}, '今天')}</span>` : ''}
          <span class="ddate">${d.date.slice(5).replace('-', '/')}</span></span>
        <span class="mday-counts">${counts}</span>
        <span class="chev">▸</span>
      </div>
      <div class="mday-body">${body}</div>
    </div>`;
  }).join('');
  $('table-body').innerHTML = `<tr><td colspan="3"><div class="mweek">${rows}</div></td></tr>`;
  $('week-table').classList.toggle('editing', false);
  $('table-body').querySelectorAll('.mday-head').forEach(h => {
    const toggle = () => {
      const el = h.closest('.mday'); const d = +el.dataset.day;
      const open = el.classList.toggle('open');
      if (open) expandedDays.add(d); else expandedDays.delete(d);
      h.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    h.onclick = toggle;
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  });
}

function renderDesktopTable(w) {
  const today = state.meta?.today;
  const byCell = new Map(); // key `${day}-${period}` -> entries
  for (const e of w.entries) {
    const k = `${e.day}-${e.period}`;
    if (!byCell.has(k)) byCell.set(k, []);
    byCell.get(k).push(e);
  }
  const rows = w.days.map((d, i) => {
    const dayNo = i + 1;
    const isToday = d.date === today;
    const isWeekend = dayNo >= 6;
    const cells = PERIODS.map(p => {
      const list = (byCell.get(`${dayNo}-${p.key}`) || []).slice().sort((a, b) => a.seq - b.seq || a.id - b.id);
      // 同格多会议：按顺序套用固定色阶（m-0..m-5），便于区分
      const cards = list.map((e, idx) => meetingCard(e, p.cls, idx)).join('');
      const addBtn = state.editing
        ? `<button class="add-cell" data-act="add" data-day="${dayNo}" data-period="${p.key}">${ICON.plus} 添加会议</button>` : '';
      // 必须用 .cell 包裹：添加按钮/占位符的样式挂在 .cell 下
      const emptyCls = cards ? '' : ' empty';
      return `<td data-cell="${dayNo}-${p.key}"><div class="cell${emptyCls}">${cards || ''}${addBtn}
        ${cards ? '' : (!state.editing ? '<div class="placeholder">—</div>' : '')}</div></td>`;
    }).join('');
    const todayTag = isToday ? `<span class="today-tag">${copyText('home.today_badge', {}, '今天')}</span>` : '';
    return `<tr class="${isToday ? 'today' : ''} ${isWeekend ? 'weekend' : ''}" data-day="${dayNo}">
      <td><div class="row-day"><span class="dname">${d.name}${todayTag}</span><span class="ddate">${d.date}</span></div></td>
      ${cells}</tr>`;
  });
  const tbody = $('table-body');
  tbody.innerHTML = rows.join('');
  tbody.classList.toggle('editing', state.editing);
  $('week-table').classList.toggle('editing', state.editing);
}

/* 卡片时间显示：9：00 或 9：00 - 10：00（全角冒号；有预期结束时间则显示范围） */
function fmtCardTime(e) {
  const c = (s) => String(s || '').replace(/:/g, '：');
  const t = c(e.time);
  return e.time_end ? `${t} - ${c(e.time_end)}` : t;
}

function meetingCard(e, periodCls, shadeIdx = 0, readonly = false) {
  const title = e.title ? `<div class="m-title">${esc(e.title)}</div>` : '';
  // 参与人员：直接写具体人员（无前缀）；备注带「备注：」前缀
  const parts = e.participants ? `<div class="m-parts">${esc(e.participants)}</div>` : '';
  const remark = e.remark ? `<div class="m-remark"><span class="lb">${copyText('home.remark_label', {}, '备注：')}</span>${esc(e.remark)}</div>` : '';
  // 主办（第五行，右下角右对齐）：xx部门 + 主办人 + 主办
  const unit = (e.org_unit || '').trim(), person = (e.org_person || '').trim();
  let orgText = '';
  if (unit || person) orgText = `${unit}${person}${copyText('home.organizer_suffix', {}, '主办')}`;
  else if (e.organizer) orgText = e.organizer;
  const org = orgText ? `<div class="m-foot"><span class="m-org">（${esc(orgText)}）</span></div>` : '';
  // 编辑者模式：卡片右上角显示带文字标签的操作按钮（纯净模式下也清晰可见）
  const act = (!readonly && state.editing) ? `
    <div class="edit-actions">
      <button class="btn sm" data-act="edit" data-id="${e.id}" title="编辑本会议">编辑</button>
      <button class="btn sm danger" data-act="del" data-id="${e.id}" title="删除本会议">删除</button>
    </div>` : '';
  const tag = e.label ? `（${esc(e.label)}） ` : '';
  // 时间行：标记 + 时间；分号+空格后接会议地点
  const timeLine = `${fmtCardTime(e)}${e.location ? `； ${esc(e.location)}` : ''}`;
  return `<div class="meeting ${periodCls} m-${shadeIdx % 6} ${(!readonly && state.editing) ? 'editing' : ''}" data-id="${e.id}"
    tabindex="0" role="button" aria-label="查看会议详情">
    ${title}
    <div class="m-time">${tag}${timeLine}</div>
    ${parts}${remark}${act}
    ${org}</div>`;
}

/* ---------------- 不定期会议（无固定日期/时间，按周归属） ---------------- */
function flexCard(e, shadeIdx = 0) {
  const title = e.title ? `<div class="m-title">${esc(e.title)}</div>` : '';
  const parts = e.participants ? `<div class="m-parts">${esc(e.participants)}</div>` : '';
  const remark = e.remark ? `<div class="m-remark"><span class="lb">${copyText('home.remark_label', {}, '备注：')}</span>${esc(e.remark)}</div>` : '';
  const unit = (e.org_unit || '').trim(), person = (e.org_person || '').trim();
  let orgText = '';
  if (unit || person) orgText = `${unit}${person}${copyText('home.organizer_suffix', {}, '主办')}`;
  else if (e.organizer) orgText = e.organizer;
  const org = orgText ? `<div class="m-foot"><span class="m-org">（${esc(orgText)}）</span></div>` : '';
  const act = state.editing ? `
    <div class="edit-actions">
      <button class="btn sm" data-act="flex-edit" data-id="${e.id}" title="编辑本会议">编辑</button>
      <button class="btn sm danger" data-act="flex-del" data-id="${e.id}" title="删除本会议">删除</button>
    </div>` : '';
  // 首行：标记 + 地点（无时间）；标记可省略
  const tag = e.label ? `（${esc(e.label)}） ` : '';
  const first = (tag || e.location) ? `<div class="m-time">${tag}${e.location ? esc(e.location) : ''}</div>` : '';
  return `<div class="meeting flex-item m-${shadeIdx % 6} ${state.editing ? 'editing' : ''}" data-id="${e.id}" data-flex="1"
    tabindex="0" role="button" aria-label="查看不定期会议详情">
    ${title}${first}${parts}${remark}${act}${org}</div>`;
}

function renderFlex(w) {
  const el = $('flex-area');
  if (!el) return;
  const list = (w.flex_entries || []).slice().sort((a, b) => a.seq - b.seq || a.id - b.id);
  const cards = list.map((e, idx) => flexCard(e, idx)).join('');
  const addBtn = state.editing
    ? `<button class="btn sm" data-act="flex-add">${ICON.plus} 添加不定期会议</button>` : '';
  el.innerHTML = `
    <div class="flex-list">${cards || (state.editing ? '' : `<div class="flex-empty">${copyText('home.flex_empty', {}, '本周暂无不定期会议')}</div>`)}</div>
    ${addBtn}`;
}

/* ---------------- 备注 / 制表人 ---------------- */
function renderNote(w) {
  const wrap = $('note-area');
  if (state.editing) {
    wrap.innerHTML = `
      <textarea id="note-text" class="field" rows="3" placeholder="${copyText('home.note_placeholder', {}, '填写本周备注（任意文本）')}">${esc(w.note)}</textarea>
      <div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap">
        <span style="font-size:13px;color:var(--text-2)">${copyText('home.prepared_by_label', {}, '制表人')}：</span>
        <input id="prep-input" class="field" style="max-width:220px" placeholder="${copyText('home.prepared_by_placeholder', {}, '填写制表人姓名')}" value="${esc(w.prepared_by)}">
        <button class="btn primary sm" id="note-save">${ICON.check} 保存备注与制表人</button>
      </div>`;
    $('note-save').onclick = saveNoteMeta;
    $('note-text').addEventListener('input', () => { noteDirty = true; });
    $('prep-input').addEventListener('input', () => { noteDirty = true; });
  } else {
    wrap.innerHTML = `
      <div class="nc-body">${esc(w.note) || `<span style="color:var(--text-3)">${copyText('home.note_empty', {}, '（本周暂无备注）')}</span>`}</div>
      <div class="nc-foot">
        <span>${copyText('home.prepared_by_label', {}, '制表人')}：</span><span class="sign">${esc(w.prepared_by || copyText('home.prepared_by_unset', {}, '未填写'))}</span>
      </div>`;
  }
}

async function saveNoteMeta() {
  const note = $('note-text').value.trim();
  const prepared_by = $('prep-input').value.trim();
  const p1 = API.put(`/api/weeks/${state.weekId}/note`, { note });
  const p2 = API.put(`/api/weeks/${state.weekId}/prepared_by`, { prepared_by });
  try { await Promise.all([p1, p2]); noteDirty = false; toast(copyText('home.note_saved', {}, '备注与制表人已保存')); await loadWeek(state.weekId, true); }
  catch (err) { toast(err.message, 'err'); }
}

/* ---------------- 编辑模式 ---------------- */
function enterEdit() {
  if (!API.user()) { toast('请先登录', 'err'); return; }
  if (!state.editable) { toast('历史周为只读，仅本周可编辑', 'err'); return; }
  state.editing = true;
  const btn = $('btn-edit');
  btn.textContent = '完成编辑';
  btn.classList.add('primary');
  render(); // 重新渲染以显示编辑控件
  toast(copyText('home.edit_mode_hint', {}, '编辑模式：点击卡片修改，点击“添加会议”新增，保存后自动生成修改记录'));
}

async function exitEdit() {
  if (!await confirmLeaveDirty()) return;   // 备注未保存时先确认，避免静默丢失
  noteDirty = false;
  state.editing = false;
  const btn = $('btn-edit');
  btn.textContent = '编辑本周';
  btn.classList.add('primary');   // 与初始态一致，避免退出后按钮变透明
  render();
}

/* 会议卡片 → 放大查看只读详情（今日卡片/周表/手机折叠通用；编辑/删除按钮除外）。
   支持键盘：卡片可聚焦，回车/空格打开详情。 */
function openCardDetail(card) {
  if (card.dataset.flex) {
    const f = state.week?.flex_entries?.find(x => x.id === +card.dataset.id);
    if (f) openEntryDetail({ ...f, flex: true }, state.week.days);
    return;
  }
  const e = state.week?.entries.find(x => x.id === +card.dataset.id);
  if (e) openEntryDetail(e, state.week.days);
}
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-act]')) return;   // 编辑/删除等操作按钮交给表格处理器
  const card = ev.target.closest('.meeting');
  if (card && state.week) openCardDetail(card);
});
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  if (ev.target.closest('button, [data-act], input, select, textarea')) return;   // 按钮/表单不触发详情
  const card = ev.target.closest('.meeting');
  if (card && state.week) { ev.preventDefault(); openCardDetail(card); }
});

/* 表格事件（事件委托） */
$('week-table').addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  if (act === 'add') {
    const day = +t.dataset.day, period = t.dataset.period;
    openEntryForm({ weekId: state.weekId, day, period,
      onSave: (payload, done) => saveEntry(payload, null, done) });
  } else if (act === 'edit') {
    const e = state.week.entries.find(x => x.id === +t.dataset.id);
    if (!e) return;
    openEntryForm({ weekId: state.weekId, entry: e, day: e.day, period: e.period,
      onSave: (payload, done) => saveEntry(payload, e.id, done) });
  } else if (act === 'del') {
    confirmDelete(+t.dataset.id);
  }
});

async function saveEntry(payload, id = null, done = null) {
  try {
    if (id) await API.put(`/api/weeks/${state.weekId}/entries/${id}`, payload);
    else await API.post(`/api/weeks/${state.weekId}/entries`, payload);
    if (done) done();   // 仅保存成功后才关闭表单弹窗（失败保留已填内容，避免丢失）
    toast(copyText(id ? 'home.meeting_updated' : 'home.meeting_added', {}, id ? '会议已更新' : '会议已添加'));
    await loadWeek(state.weekId, true);
    state.editing = true; render();
  } catch (err) { toast(err.message, 'err'); }
}

/* 不定期会议：独立事件委托（不在周表内，需单独监听） */
$('flex-area').addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  const act = t.dataset.act;
  if (act === 'flex-add') {
    openEntryForm({ weekId: state.weekId, flex: true,
      onSave: (payload, done) => saveFlexEntry(payload, null, done) });
  } else if (act === 'flex-edit') {
    const f = (state.week.flex_entries || []).find(x => x.id === +t.dataset.id);
    if (!f) return;
    openEntryForm({ weekId: state.weekId, flex: true, entry: f,
      onSave: (payload, done) => saveFlexEntry(payload, f.id, done) });
  } else if (act === 'flex-del') {
    confirmDeleteFlex(+t.dataset.id);
  }
});

async function saveFlexEntry(payload, id = null, done = null) {
  try {
    if (id) await API.put(`/api/weeks/${state.weekId}/flex-entries/${id}`, payload);
    else await API.post(`/api/weeks/${state.weekId}/flex-entries`, payload);
    if (done) done();
    toast(copyText(id ? 'home.flex_updated' : 'home.flex_added', {}, id ? '不定期会议已更新' : '不定期会议已添加'));
    await loadWeek(state.weekId, true);
    state.editing = true; render();
  } catch (err) { toast(err.message, 'err'); }
}

function confirmDeleteFlex(id) {
  const f = (state.week.flex_entries || []).find(x => x.id === id);
  const bd = openModal(copyText('home.flex_delete_title', {}, '删除不定期会议'),
    `<p style="color:var(--text-2)">${copyText('home.delete_confirm', { title: f?.title || '' }, '确定删除「{title}」吗？')}<br>
     ${copyText('home.delete_revision_hint', {}, '删除后将生成一条修改记录，可随时在“修改记录”中回滚恢复。')}</p>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn danger" data-ok>${ICON.trash} 删除</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  bd.querySelector('[data-ok]').onclick = async () => {
    closeModal(bd);
    try {
      await API.del(`/api/weeks/${state.weekId}/flex-entries/${id}`);
      toast(copyText('home.deleted', {}, '已删除')); await loadWeek(state.weekId, true);
      state.editing = true; render();
    } catch (err) { toast(err.message, 'err'); }
  };
}

function confirmDelete(id) {
  const e = state.week.entries.find(x => x.id === id);
  const bd = openModal(copyText('home.delete_title', {}, '删除会议'),
    `<p style="color:var(--text-2)">${copyText('home.delete_entry_confirm', { entry: `${e?.time || ''} ${e?.location || ''}` }, '确定删除「{entry}」这条安排吗？')}<br>
     ${copyText('home.delete_revision_hint', {}, '删除后将生成一条修改记录，可随时在“修改记录”中回滚恢复。')}</p>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn danger" data-ok>${ICON.trash} 删除</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  bd.querySelector('[data-ok]').onclick = async () => {
    closeModal(bd);
    try {
      await API.del(`/api/weeks/${state.weekId}/entries/${id}`);
      toast(copyText('home.deleted', {}, '已删除')); await loadWeek(state.weekId, true);
      state.editing = true; render();
    } catch (err) { toast(err.message, 'err'); }
  };
}

/* ---------------- 修订记录 ---------------- */
$('btn-revisions').onclick = () => openRevisions();

async function openRevisions() {
  if (!state.week) return;
  const w = state.week;
  const body = openDrawer(`${ICON.history} ${copyText('home.revisions_title', {}, '修改记录')}`);
  body.innerHTML = '<div class="skeleton" style="height:80px"></div>';
  let data;
  try { data = await API.get(`/api/weeks/${state.weekId}/revisions?limit=1000`); }
  catch (err) { body.innerHTML = `<p style="color:var(--red)">${esc(err.message)}</p>`; return; }
  const actions = { create: copyText('home.revision_action_create', {}, '新增'), update: copyText('home.revision_action_update', {}, '修改'), delete: copyText('home.revision_action_delete', {}, '删除'), note: copyText('home.revision_action_note', {}, '备注'), prepared_by: copyText('home.revision_action_prepared_by', {}, '制表人'),
                    revert: copyText('home.revision_action_revert', {}, '回滚'), init: copyText('home.revision_action_init', {}, '初始化'), inherit: copyText('home.revision_action_inherit', {}, '继承'),
                    flex_create: copyText('home.revision_action_create', {}, '新增'), flex_update: copyText('home.revision_action_update', {}, '修改'), flex_delete: copyText('home.revision_action_delete', {}, '删除') };
  if (!data.revisions.length) {
    body.innerHTML = `<p style="color:var(--text-3);text-align:center;padding:30px 0">${copyText('home.revisions_empty', {}, '暂无修改记录')}</p>`;
    return;
  }
  const truncated = data.revisions.length >= 1000
    ? `<p style="color:var(--text-3);font-size:12px;text-align:center;padding:4px 0">${copyText('home.revisions_truncated', {}, '已显示最近 1000 条修改记录（更早记录请通过导出/备份查看）')}</p>` : '';
  // 按小时分组：同一小时内的多次修改合并为一个可展开块
  const groups = new Map();
  for (const r of data.revisions) {
    const key = r.created_at.slice(0, 13); // YYYY-MM-DD HH
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const hourBlocks = [...groups.entries()].map(([hour, list]) => `
    <div class="rev-hour">
      <div class="rev-hour-head" tabindex="0" role="button" aria-expanded="false">
        <span class="chev"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
        <b>${esc(hour.replace('-', '/').replace('-', '/'))}:00</b>
        <span style="color:var(--text-3);font-size:12px">${copyText('home.revisions_hour_summary', { count: list.length }, '{count} 次修改 · 点击展开')}</span>
      </div>
      <div class="rev-hour-body">
        ${list.map(r => `
          <div class="rev-item" data-rid="${r.id}" data-message="${esc(r.message)}" tabindex="0" role="button">
            <div class="r-top"><span class="r-msg">${esc(r.message)}</span>
              <span class="r-action ${esc(r.action)}">${actions[r.action] || esc(r.action)}</span></div>
            <div class="r-meta"><span>${ICON.users} ${esc(r.author)}</span><span>${ICON.clock} ${esc(r.created_at)}</span></div>
          </div>`).join('')}
      </div>
    </div>`).join('');
  body.innerHTML = truncated + hourBlocks;

  body.querySelectorAll('.rev-hour-head').forEach(h => {
    const toggle = () => {
      const open = h.closest('.rev-hour').classList.toggle('open');
      h.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    h.onclick = toggle;
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  });
  body.querySelectorAll('.rev-item').forEach(el => {
    const show = () => showDiff(el.dataset.rid, el.dataset.message);
    el.onclick = show;
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } });
  });
}

async function showDiff(rid, message) {
  let data;
  try { data = await API.get(`/api/weeks/${state.weekId}/revisions/${rid}`); }
  catch (err) { toast(err.message, 'err'); return; }
  const name = (x) => x ? esc(x) : copyText('home.revision_empty_value', {}, '（空）');
  const items = data.diff.map(d => {
    if (d.kind === 'added') return `<div class="diff-item added"><div class="d-field">＋ ${esc(d.field)}</div>
      <div class="d-line">${fmtEntryLine(d.entry)}</div></div>`;
    if (d.kind === 'removed') return `<div class="diff-item removed"><div class="d-field">－ ${esc(d.field)}</div>
      <div class="d-line">${fmtEntryLine(d.entry)}</div></div>`;
    if (d.kind === 'updated') return `<div class="diff-item updated"><div class="d-field">↻ ${esc(d.field)}</div>
      <div class="d-line">${fmtEntryLine(d.entry)}</div></div>`;
    return `<div class="diff-item updated"><div class="d-field">${esc(d.field)}</div>
      <div class="d-line"><span class="old">${name(d.old)}</span> → <span class="new">${name(d.new)}</span></div></div>`;
  }).join('');
  const canRevert = state.editing && API.user();
  const bd = openModal(copyText('home.revision_diff_title', { id: rid }, '修订 #{id} · 差异详情'),
    `<div style="font-size:13px;color:var(--text-2);margin-bottom:10px">${esc(message)}<br>
      <span style="font-size:12px;color:var(--text-3)">${esc(data.author)} · ${esc(data.created_at)}</span></div>
     <div class="diff-list">${items || `<span style="color:var(--text-3)">${copyText('home.revision_no_diff', {}, '无字段级差异（如顺序调整）')}</span>`}</div>`,
    canRevert ? `<button class="btn" data-cancel>关闭</button>
      <button class="btn danger" data-ok>${ICON.branch} 回滚到本修订</button>` : `<button class="btn" data-cancel>关闭</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  const ok = bd.querySelector('[data-ok]');
  if (ok) ok.onclick = async () => {
    if (!await confirmDialog(copyText('home.revision_revert_confirm', {}, '回滚后本周安排将恢复为该修订时的状态，并生成新的修改记录。确定回滚？'),
                             { okText: '回滚', danger: true })) return;
    closeModal(bd);
    try {
      await API.post(`/api/weeks/${state.weekId}/revisions/${rid}/revert`);
      toast(copyText('home.reverted', {}, '已回滚')); await loadWeek(state.weekId, true);
      state.editing = true; render(); openRevisions();
    } catch (err) { toast(err.message, 'err'); }
  };
}

function fmtEntryLine(e) {
  const day = copyEsc(t(`home.day_${['mon','tue','wed','thu','fri','sat','sun'][(e.day - 1) % 7]}`, {}, DAY_KEYS[(e.day - 1) % 7]));
  const per = e.period === 'am' ? copyText('home.period_am', {}, '上午') : e.period === 'pm' ? copyText('home.period_pm', {}, '下午') : esc(e.period);
  return `<b>${day}·${per}</b> ${esc(e.time)} · ${esc(e.location)} · ${copyText('home.organizer_label', {}, '主办')}：${esc(e.organizer)}`;
}

/* ---------------- 导航 ---------------- */
async function stepWeek(days) {
  if (!state.weekId) return;
  if (!await confirmLeaveDirty()) return;
  const d = parseDate(state.weekId);
  d.setDate(d.getDate() + days);
  loadWeek(fmt(d));
}

/* ---------------- 自动刷新（实时显示他人编辑） ---------------- */
function startPolling() {
  setInterval(async () => {
    if (document.hidden || state.editing) return;
    if (document.querySelector('.backdrop.show')) return;
    try {
      const w = await API.get(`/api/weeks/by-date/${state.weekId}`);
      if (w.updated_at !== state.week?.updated_at) {
        state.week = w; render();
      }
    } catch { /* 网络抖动忽略 */ }
  }, 30000);
}

init();
