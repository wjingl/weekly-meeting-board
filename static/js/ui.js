/* 通用 UI：图标、Toast、弹窗、抽屉 */

/* ---------- 安全的 localStorage（禁用存储 / 隐私模式下不抛错，避免初始化中断） ---------- */
export const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 忽略 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 忽略 */ } },
};

export const ICON = {
  calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
  pin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>',
  users: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  flag: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>',
  edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  chevL: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  chevR: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  chart: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  history: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><path d="M12 7v5l3 3"/></svg>',
  branch: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
  note: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  sun: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="19.1" x2="7" y2="17"/><line x1="17" y1="7" x2="19.1" y2="4.9"/></svg>',
  moon: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  sun_am: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="19.1" x2="7" y2="17"/><line x1="17" y1="7" x2="19.1" y2="4.9"/></svg>',
  moon_pm: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
  star: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  lock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  logout: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  sunBold: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="19.1" x2="7" y2="17"/><line x1="17" y1="7" x2="19.1" y2="4.9"/></svg>',
};

/* ---------- Toast ---------- */
export function toast(msg, type = 'ok', ms = 2600) {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; document.body.appendChild(wrap); }
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, ms);
}

/* ---------- Modal ---------- */
let _modalCount = 0;   // 统计打开的弹窗/抽屉数，控制背景滚动锁定
let _modalSeq = 0;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function openModal(title, bodyHTML, footHTML = '', onClose = null) {
  const bd = document.createElement('div');
  bd.className = 'backdrop show';
  const tid = `m-title-${++_modalSeq}`;
  bd.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="${tid}">
      <div class="m-head"><h3 id="${tid}">${title}</h3>
        <button class="modal-close" data-close aria-label="关闭">${ICON.close}</button></div>
      <div class="m-body">${bodyHTML}</div>
      ${footHTML ? `<div class="m-foot">${footHTML}</div>` : ''}
    </div>`;
  document.body.appendChild(bd);
  // 统一关闭：头部 X / 底部 data-close 按钮 / 点击遮罩 都走同一路径（支持 onClose 回调，
  // 例如 QR 传输弹窗借此释放摄像头与定时器；detail 弹窗的“关闭”按钮也自动生效）
  const doClose = () => { if (onClose) onClose(); closeModal(bd); };
  bd.querySelectorAll('[data-close]').forEach(el => { el.onclick = doClose; });
  bd.addEventListener('click', (e) => { if (e.target === bd) doClose(); });
  // 键盘：Esc 关闭最上层弹窗；Tab 焦点圈定在弹窗内（焦点陷阱）
  const onKey = (e) => {
    if (e.key === 'Escape') {
      const openModals = document.querySelectorAll('.backdrop.show');
      if (openModals[openModals.length - 1] === bd) { e.preventDefault(); doClose(); }
    } else if (e.key === 'Tab') {
      const els = [...bd.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  bd._onKey = onKey;
  bd._prevFocus = document.activeElement;
  _modalCount++;
  document.body.classList.add('modal-open');
  setTimeout(() => {   // 焦点移入弹窗（优先输入框 / 确认按钮）
    const t = bd.querySelector('input:not([type="hidden"]), select, textarea, button[data-ok], button[data-cancel]');
    if (t) t.focus();
  }, 0);
  return bd;
}
export function closeModal(bd) {
  if (!bd) return;
  if (bd._onKey) document.removeEventListener('keydown', bd._onKey);
  bd.classList.remove('show');
  setTimeout(() => bd.remove(), 150);
  _modalCount = Math.max(0, _modalCount - 1);
  if (_modalCount === 0) document.body.classList.remove('modal-open');
  if (bd._prevFocus && typeof bd._prevFocus.focus === 'function') { try { bd._prevFocus.focus(); } catch { /* 忽略 */ } }
}
export function closeAllModals() {
  document.querySelectorAll('.backdrop.show').forEach(closeModal);
}

/* 统一确认框（替代浏览器原生 confirm，与全站弹窗风格一致；返回 Promise<boolean>） */
export function confirmDialog(message, { okText = '确定', okClass = 'primary', title = '请确认', danger = false } = {}) {
  return new Promise((resolve) => {
    const bd = openModal(title, `<p style="color:var(--text-2)">${message}</p>`,
      `<button class="btn" data-cancel>取消</button>
       <button class="btn ${danger ? 'danger' : okClass}" data-ok>${okText}</button>`);
    bd.querySelector('[data-cancel]').onclick = () => { closeModal(bd); resolve(false); };
    bd.querySelector('[data-ok]').onclick = () => { closeModal(bd); resolve(true); };
  });
}

/* ---------- Drawer ---------- */
export function openDrawer(headHTML) {
  let dr = document.querySelector('.drawer');
  if (!dr) {
    dr = document.createElement('div');
    dr.className = 'drawer';
    dr.setAttribute('role', 'dialog');
    dr.setAttribute('aria-modal', 'true');
    document.body.appendChild(dr);
    dr.addEventListener('click', (e) => { if (e.target === dr) closeDrawer(); });
  }
  dr.innerHTML = `
    <div class="d-head"><h3>${headHTML}</h3>
      <button class="modal-close" data-close aria-label="关闭">${ICON.close}</button></div>
    <div class="d-body"></div>`;
  dr.querySelector('[data-close]').onclick = () => closeDrawer();
  dr.classList.add('show');
  _modalCount++;
  document.body.classList.add('modal-open');
  // Esc 关闭抽屉（若已有弹窗在上层则由弹窗处理）
  const onKey = (e) => {
    if (e.key === 'Escape' && !document.querySelector('.backdrop.show')) { e.preventDefault(); closeDrawer(); }
  };
  document.addEventListener('keydown', onKey);
  dr._onKey = onKey;
  return dr.querySelector('.d-body');
}
export function closeDrawer() {
  const dr = document.querySelector('.drawer');
  if (!dr) return;
  if (dr._onKey) document.removeEventListener('keydown', dr._onKey);
  dr.classList.remove('show');
  setTimeout(() => dr.remove(), 220);
  _modalCount = Math.max(0, _modalCount - 1);
  if (_modalCount === 0) document.body.classList.remove('modal-open');
}

/* ---------- 主题（深色 / 浅色） ---------- */
export function getTheme() {
  return ls.get('mtheme') || 'light';
}
export function applyTheme(t, announce = true) {
  document.documentElement.setAttribute('data-theme', t);
  ls.set('mtheme', t);
  if (announce) window.dispatchEvent(new Event('themechange'));
}
export function initTheme() { applyTheme(getTheme(), false); }
export function toggleTheme() { applyTheme(getTheme() === 'dark' ? 'light' : 'dark'); }
export function themeIcon() {
  return getTheme() === 'dark'
    ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="19.1" x2="7" y2="17"/><line x1="17" y1="7" x2="19.1" y2="4.9"/></svg>'
    : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
}

/* ---------- 日期工具 ---------- */
export function mondayOf(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); }
export function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
