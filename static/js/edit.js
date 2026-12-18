/* 会议编辑表单：结构化字段 + 格式校验 + 填写提示
   时段由时间自动分配（12:00 分界：<12:00 上午，≥12:00 下午，晚上并入下午） */
import API from './api.js?v=10';
import { ICON, openModal, closeModal, esc, toast } from './ui.js?v=10';
import { t, copyEsc, copyReady } from './copy.js?v=2';

const copyText = (key, vars = {}, fallback = '') => copyEsc(t(key, vars, fallback));
// copy.js applies defaults synchronously, while this promise picks up server overrides when available.
const copyReadySafe = Promise.resolve(copyReady).catch(() => null);
await copyReadySafe;

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const WEEKDAY_KEYS = [
  'home.day_mon', 'home.day_tue', 'home.day_wed', 'home.day_thu',
  'home.day_fri', 'home.day_sat', 'home.day_sun',
];
// 严格时间格式：8 / 8:30 / 8:30-9:30 / 8:30~9:30（24 小时制，分 0-59）
const TIME_RE = /^([01]?\d|2[0-3])([:：点.][0-5]\d)?(\s*[-~至]\s*([01]?\d|2[0-3])([:：点.][0-5]\d)?)?$/;

/* 解析时间文本（支持 "8:30-9:30"）为分钟数；返回 null 表示无法解析 */
function parseHM(txt) {
  if (!txt) return null;
  const m = String(txt).match(/(\d{1,2})\s*[:：点.]?\s*(\d{0,2})/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  if (h > 23) return null;
  const min = m[2] ? parseInt(m[2], 10) : 0;
  if (min > 59) return null;
  return h * 60 + min;
}

/* ---------- 常用快捷选项（录入辅助下拉） ----------
   开会地点/主办单位/主办人/参与人员 等高频重复内容：点击输入时弹出下拉快捷选择，
   也可自由编辑；支持把当前输入"收藏"为常用项，并可增删管理（登录编辑者可用）。 */
const QUICK_FIELDS = [
  { sel: '#ef-loc', field: 'location', label: '开会地点', labelKey: 'home.quick_location_label' },
  { sel: '#ef-org-unit', field: 'org_unit', label: '主办单位', labelKey: 'home.quick_org_unit_label' },
  { sel: '#ef-org-person', field: 'org_person', label: '主办人', labelKey: 'home.quick_org_person_label' },
  { sel: '#ef-parts', field: 'participants', label: '参与人员', labelKey: 'home.quick_participants_label' },
  { sel: '#ef-label', field: 'label', label: '标记', labelKey: 'home.quick_label_label' },
];
const quickCache = new Map();      // field -> [{id, value}]
let activeDropdown = null;

export async function loadQuick(field, force = false) {
  if (force || !quickCache.has(field)) {
    try {
      const d = await API.get(`/api/quick-options?field=${field}`);
      quickCache.set(field, d.options || []);
    } catch { quickCache.set(field, []); }
  }
  return quickCache.get(field);
}

export function setupQuickDropdown(input, field, label, labelKey = '') {
  const wrap = document.createElement('div');
  wrap.className = 'quick-wrap';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  const dd = document.createElement('div');
  dd.className = 'quick-dd';
  dd.style.display = 'none';
  wrap.appendChild(dd);

  const close = () => { dd.style.display = 'none'; if (activeDropdown === dd) activeDropdown = null; };

  async function render(options, query) {
    const q = (query || '').trim().toLowerCase();
    const list = options.filter(o => !q || o.value.toLowerCase().includes(q));
    const cur = input.value.trim();
    const canAdd = cur && !options.some(o => o.value === cur);
    const labelText = t(labelKey, {}, label);
    dd.innerHTML = `
      <div class="quick-list">
        ${list.length ? list.slice(0, 8).map(o =>
          `<div class="quick-item" tabindex="-1" data-v="${esc(o.value)}">${esc(o.value)}</div>`).join('')
          : `<div class="quick-empty">${copyText(q ? 'home.quick_no_match' : 'home.quick_empty', {}, q ? '无匹配项' : '暂无常用项')}</div>`}
      </div>
      <div class="quick-foot">
        <button type="button" class="quick-act" tabindex="-1" data-act="add" ${canAdd ? '' : 'disabled'}>${ICON.plus} ${copyText('home.quick_add', { value: cur.slice(0, 12) }, '收藏“{value}”')}</button>
        <button type="button" class="quick-act" tabindex="-1" data-act="manage">${copyText('home.quick_manage', { label: labelText }, '管理常用{label}…')}</button>
      </div>`;
    dd.querySelectorAll('.quick-item').forEach(el => {
      el.onclick = () => {
        input.value = el.dataset.v;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        suppressFocus = true;      // 选中后回焦不再弹出下拉
        close();
        input.focus();
      };
    });
    const addBtn = dd.querySelector('[data-act="add"]');
    if (addBtn && !addBtn.disabled) addBtn.onclick = async () => {
      const v = input.value.trim();
      if (!v) return;
      try {
        await API.post('/api/quick-options', { field, value: v });
        toast(copyText('home.quick_saved', { value: v }, '已收藏：{value}'));
        const opts = await loadQuick(field, true);
        if (dd.style.display !== 'none') render(opts, input.value);
      } catch (e) { toast(e.message, 'err'); }
    };
    dd.querySelector('[data-act="manage"]').onclick = () => { close(); openQuickManage(field, label, labelKey); };
  }

  let suppressFocus = false;   // 选中收藏项后回焦时不再弹出下拉（选中即关闭）

  input.addEventListener('focus', async () => {
    if (suppressFocus) { suppressFocus = false; return; }
    // 聚焦显示全部常用项（输入过滤由 input 事件处理，避免预填值导致看不到选项）
    await render(await loadQuick(field), '');
    dd.style.display = '';
    activeDropdown = dd;
  });
  // 焦点移到其他输入框/外部时自动关闭下拉（挂在下拉容器上，捕获内部焦点变化；
  // 下拉项/按钮均不可 Tab 聚焦，因此 Tab 到下一输入框即触发关闭）
  wrap.addEventListener('focusout', () => {
    setTimeout(() => {
      if (document.activeElement !== input && !wrap.contains(document.activeElement)) close();
    }, 0);
  }, true);
  input.addEventListener('input', () => {
    if (dd.style.display !== 'none') loadQuick(field).then(o => render(o, input.value));
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dd.style.display !== 'none') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  document.addEventListener('click', (e) => { if (activeDropdown === dd && !wrap.contains(e.target)) close(); }, true);
}

export async function openQuickManage(field, label, labelKey = '') {
  let options = await loadQuick(field, true);
  const labelText = t(labelKey, {}, label);
  const bd = openModal(copyText('home.quick_manage_title', { label: labelText }, '管理常用{label}'),
    `<p style="color:var(--text-3);font-size:12px;margin-bottom:8px">${copyText('home.quick_manage_hint', {}, '这些常用项会显示在所有编辑者的输入下拉中，便于快速选择（可随时增删）。')}</p>
     <div style="display:flex;gap:8px;margin-bottom:10px">
       <input id="qm-new" class="field" placeholder="${copyText('home.quick_new_placeholder', { label: labelText }, '新增常用{label}')}" autocomplete="off" style="flex:1">
       <button class="btn primary sm" id="qm-add">${ICON.plus} 添加</button>
     </div>
     <div class="quick-manage" id="qm-list"></div>`,
    `<button class="btn" data-close>关闭</button>`);
  const listEl = bd.querySelector('#qm-list');
  const renderList = () => {
    listEl.innerHTML = options.length ? options.map(o => `
      <div class="qm-item"><span>${esc(o.value)}</span>
        <button class="btn sm danger" data-del="${o.id}" title="${copyText('home.quick_delete_title', {}, '删除该项')}">${ICON.trash}</button></div>`).join('')
      : `<div class="quick-empty">${copyText('home.quick_empty', {}, '暂无常用项')}</div>`;
    listEl.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      try { await API.del(`/api/quick-options/${b.dataset.del}`); toast(copyText('home.quick_deleted', {}, '已删除')); }
      catch (e) { toast(e.message, 'err'); }
      options = options.filter(o => o.id !== +b.dataset.del);
      quickCache.delete(field);
      renderList();
    });
  };
  renderList();
  const doAdd = async () => {
    const v = bd.querySelector('#qm-new').value.trim();
    if (!v) { toast(copyText('home.quick_input_required', {}, '请输入内容'), 'err'); return; }
    try { await API.post('/api/quick-options', { field, value: v }); toast(copyText('home.quick_added', {}, '已添加')); bd.querySelector('#qm-new').value = ''; }
    catch (e) { toast(e.message, 'err'); }
    options = await loadQuick(field, true);
    renderList();
  };
  bd.querySelector('#qm-add').onclick = doAdd;
  bd.querySelector('#qm-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
}

/* 常用时间（按时段分组，供下拉选择；12:00 为分界，晚上 18:00 后并入下午） */
const TIME_OPTS = {
  am: ['7:00', '7:30', '8:00', '8:30', '9:00', '9:30', '10:00', '10:30', '11:00', '11:30'],
  pm: ['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30',
       '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30',
       '20:00', '20:30', '21:00', '21:30'],
};
const PERIOD_NAMES = { am: 'home.period_am', pm: 'home.period_pm' };
const ALL_TIME_OPTS = [...TIME_OPTS.am, ...TIME_OPTS.pm];
const endTimeOptionsHtml = () => ALL_TIME_OPTS.map(t => `<option value="${t}">${t}</option>`).join('');

const timeOptionsHtml = () => Object.entries(TIME_OPTS).map(([key, list]) => `
  <optgroup label="${copyText(PERIOD_NAMES[key], {}, key === 'am' ? '上午' : '下午')}">
    ${list.map(t => `<option value="${t}">${t}</option>`).join('')}
  </optgroup>`).join('');

/** 按 12:00 分界自动推断时段；无法解析时返回 null */
function periodOfTime(time) {
  const m = time.match(/(\d{1,2})\s*[:：点.]/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  if (h >= 12) return 'pm';
  if (h < 12 && h >= 5) return 'am';
  return null;
}

export async function openEntryForm({ weekId, entry = null, day = 1, period = 'am', flex = false, onSave }) {
  const e = entry || { time: '', title: '', location: '', participants: '', label: '',
                       org_unit: '', org_person: '', organizer: '', remark: '', seq: 0 };
  await copyReadySafe;
  const daySel = WEEKDAY_NAMES.map((n, i) =>
    `<option value="${i + 1}" ${i + 1 === day ? 'selected' : ''}>${copyText(WEEKDAY_KEYS[i], {}, n)}</option>`).join('');
  // 时段初始值：编辑时按时间推断（12:00 分界），否则用所在单元格时段
  const initPeriod = (e.time && periodOfTime(e.time)) || period;
  // 不定期会议：不录入 星期/时段/开会时间/预期结束时间
  const scheduleBlock = flex ? '' : `
      <div class="form-item">
        <label>${copyText('home.entry_weekday', {}, '星期')} <span class="req">*</span></label>
        <select id="ef-day" class="field">${daySel}</select>
      </div>
      <div class="form-item">
        <label>${copyText('home.entry_period', {}, '时段（按时间自动分配）')}</label>
        <select id="ef-period" class="field">
          <option value="am" ${initPeriod === 'am' ? 'selected' : ''}>${copyText('home.period_am', {}, '上午')}</option>
          <option value="pm" ${initPeriod === 'pm' ? 'selected' : ''}>${copyText('home.period_pm', {}, '下午')}</option>
        </select>
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_time', {}, '开会时间')} <span class="req">*</span> ${copyText('home.entry_time_hint', {}, '（选择或自定义，12:00 前为上午、之后为下午）')}</label>
        <select id="ef-time" class="field">
          <option value="">${copyText('home.entry_time_placeholder', {}, '请选择时间…')}</option>
          ${timeOptionsHtml()}
          <option value="__custom__">${copyText('home.entry_time_custom', {}, '自定义时间…')}</option>
        </select>
        <input id="ef-time-custom" class="field" style="display:none;margin-top:6px"
               placeholder="${copyText('home.entry_time_example', {}, '例如：8:30-9:30 或 8:00')}" autocomplete="off">
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_end_time', {}, '预期结束时间（选填）')}</label>
        <select id="ef-time-end" class="field">
          <option value="">${copyText('home.entry_end_empty', {}, '未填写')}</option>
          ${endTimeOptionsHtml()}
          <option value="__custom__">${copyText('home.entry_end_custom', {}, '自定义…')}</option>
        </select>
        <input id="ef-time-end-custom" class="field" style="display:none;margin-top:6px"
               placeholder="${copyText('home.entry_end_example', {}, '例如：9:30')}" autocomplete="off">
      </div>`;
  const hintText = flex
    ? `${ICON.note} ${copyText('home.entry_flex_hint', {}, '不定期会议不标定日期与时间，仅记录会议信息（待定事项、临时安排等）；标题必填；地点/参与人员/主办分类填写便于长期统计与词云分析。')}`
    : `${ICON.note} ${copyText('home.entry_schedule_hint', {}, '填写规范：时间从下拉选择（或自定义 24 小时制，如 8:00 / 8:30-9:30），以 12:00 为分界自动归入上午/下午（晚上并入下午）；标题/备注写明会议议题与要点；地点多处用顿号分隔；主办分“主办单位 + 主办人”填写（至少填单位）。分类填写便于长期统计与词云分析。')}`;

  const bd = openModal(
    copyText(flex ? (entry ? 'home.entry_edit_flex_title' : 'home.entry_add_flex_title') : (entry ? 'home.entry_edit_title' : 'home.entry_add_title'), {}, flex ? (entry ? '编辑不定期会议' : '新增不定期会议') : (entry ? '编辑会议' : '新增会议')),
    `
    <div class="form-grid">
      ${scheduleBlock}
      <div class="form-item full">
        <label>${copyText('home.entry_label', {}, '标记 / 字样（选填，显示在时间前，如：带报批）')}</label>
        <input id="ef-label" class="field" placeholder="${copyText('home.entry_label_placeholder', {}, '如：带报批（会议需提前报批时填写）')}" value="${esc(e.label || '')}" autocomplete="off">
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_title', {}, '会议标题')}${flex ? ' <span class="req">*</span>' : ''}</label>
        <input id="ef-title" class="field" placeholder="${copyText('home.entry_title_placeholder', {}, '例如：周安全形势分析会')}" value="${esc(e.title)}" autocomplete="off">
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_location', {}, '开会地点（多处用顿号隔开）')}</label>
        <input id="ef-loc" class="field" placeholder="${copyText('home.entry_location_placeholder', {}, '例如：武汉值班室、三楼会议室')}" value="${esc(e.location)}" autocomplete="off">
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_participants', {}, '参与人员 / 单位（多个请用顿号、隔开）')}</label>
        <input id="ef-parts" class="field" placeholder="${copyText('home.entry_participants_placeholder', {}, '例如：二部、三部参加；中心首长、部门领导参加（科室领导陪同）')}"
               value="${esc(e.participants)}" autocomplete="off">
      </div>
      <div class="form-item">
        <label>${copyText('home.entry_org_unit', {}, '主办单位')} ${flex ? '' : '<span class="req">*</span>'}</label>
        <input id="ef-org-unit" class="field" placeholder="${copyText('home.entry_org_unit_placeholder', {}, '例如：参谋部')}" value="${esc(e.org_unit || '')}" autocomplete="off">
      </div>
      <div class="form-item">
        <label>${copyText('home.entry_org_person', {}, '主办人')}</label>
        <input id="ef-org-person" class="field" placeholder="${copyText('home.entry_org_person_placeholder', {}, '例如：王五')}" value="${esc(e.org_person || '')}" autocomplete="off">
      </div>
      <div class="form-item full">
        <label>${copyText('home.entry_remark', {}, '备注（内容请写在此处）')}</label>
        <textarea id="ef-remark" class="field" rows="3" placeholder="${copyText('home.entry_remark_placeholder', {}, '会议议题与内容要点、补充说明等，如：部署本周重点工作，请提前 10 分钟入场')}">${esc(e.remark)}</textarea>
      </div>
    </div>
    <div class="hint">${hintText}</div>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn primary" data-ok>${ICON.check} 保存</button>`
  );

  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  bd.querySelector('[data-ok]').onclick = () => submit();

  /* 时间相关交互仅在非不定期模式存在 */
  if (!flex) {
    const timeSel = bd.querySelector('#ef-time');
    const timeCustom = bd.querySelector('#ef-time-custom');
    const periodSel = bd.querySelector('#ef-period');
    const known = [...timeSel.options].some(o => o.value === e.time);
    if (e.time && known) timeSel.value = e.time;
    else if (e.time) { timeSel.value = '__custom__'; timeCustom.value = e.time; timeCustom.style.display = ''; }
    const endSel = bd.querySelector('#ef-time-end');
    const endCustom = bd.querySelector('#ef-time-end-custom');
    const endKnown = [...endSel.options].some(o => o.value === e.time_end);
    if (e.time_end && endKnown) endSel.value = e.time_end;
    else if (e.time_end) { endSel.value = '__custom__'; endCustom.value = e.time_end; endCustom.style.display = ''; }
    endSel.addEventListener('change', () => {
      if (endSel.value === '__custom__') { endCustom.style.display = ''; endCustom.focus(); }
      else endCustom.style.display = 'none';
    });
    const autoEnd = (startTxt) => {
      if (endSel.value && endSel.value !== '__custom__') return;   // 已有结束时间则不覆盖
      const m = startTxt.match(/(\d{1,2}):(\d{2})/);
      if (!m) return;
      const total = (+m[1]) * 60 + (+m[2]) + 60;
      const cand = `${total / 60 | 0}:${String(total % 60).padStart(2, '0')}`;
      if (ALL_TIME_OPTS.includes(cand)) endSel.value = cand;
      else { endSel.value = '__custom__'; endCustom.value = cand; endCustom.style.display = ''; }
    };
    timeSel.addEventListener('change', () => {
      if (timeSel.value === '__custom__') { timeCustom.style.display = ''; timeCustom.focus(); return; }
      timeCustom.style.display = 'none';
      // 自动分配时段：12:00 分界
      if (timeSel.value) {
        const p = periodOfTime(timeSel.value);
        if (p) periodSel.value = p;
        if (!e.time_end) autoEnd(timeSel.value);   // 新会议自动补预期结束时间
      }
    });
    /* 自定义时间输入时也自动分配时段 */
    timeCustom.addEventListener('input', () => {
      const p = periodOfTime(timeCustom.value);
      if (p) periodSel.value = p;
    });
  }

  /* 常用快捷选择下拉（地点/主办单位/主办人/参与人员）：点击输入弹出，可收藏、可管理 */
  QUICK_FIELDS.forEach(({ sel, field, label, labelKey }) => {
    const inp = bd.querySelector(sel);
    if (inp) setupQuickDropdown(inp, field, label, labelKey);
  });

  // 回车快速提交（自定义时间输入框除外——它要自由输入）
  bd.querySelectorAll('input').forEach(i => i.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && i.id !== 'ef-time-custom') { ev.preventDefault(); submit(); }
  }));
  setTimeout(() => (flex ? bd.querySelector('#ef-title') : bd.querySelector('#ef-time')).focus(), 60);

  function submit() {
    const title = bd.querySelector('#ef-title').value.trim();
    const location = bd.querySelector('#ef-loc').value.trim();
    const participants = bd.querySelector('#ef-parts').value.trim();
    const org_unit = bd.querySelector('#ef-org-unit').value.trim();
    const org_person = bd.querySelector('#ef-org-person').value.trim();
    const remark = bd.querySelector('#ef-remark').value.trim();
    const label = bd.querySelector('#ef-label').value.trim();

    // 不定期会议：仅标题必填，不标定时间/日期
    if (flex) {
      if (!title) { toast(copyText('home.entry_required_title', {}, '请填写会议标题'), 'err'); bd.querySelector('#ef-title').focus(); return; }
      onSave({ seq: e.seq ?? 0, title, location, participants,
               org_unit, org_person, remark, label },
             () => closeModal(bd));
      return;
    }

    const period = bd.querySelector('#ef-period').value;
    let time = bd.querySelector('#ef-time').value;
    if (time === '__custom__') time = bd.querySelector('#ef-time-custom').value.trim();
    else if (time) time = time.trim();
    let time_end = bd.querySelector('#ef-time-end').value;
    if (time_end === '__custom__') time_end = bd.querySelector('#ef-time-end-custom').value.trim();
    else if (time_end) time_end = time_end.trim();

    if (!time) { toast(copyText('home.entry_time_required', {}, '开会时间不能为空'), 'err'); bd.querySelector('#ef-time').focus(); return; }
    if (!TIME_RE.test(time)) { toast(copyText('home.entry_time_invalid', {}, '时间格式建议：8:00 或 8:30-9:30（24 小时制）'), 'err'); bd.querySelector('#ef-time-custom').focus(); return; }
    if (time_end && !TIME_RE.test(time_end)) { toast(copyText('home.entry_end_invalid', {}, '预期结束时间格式建议：9:30（24 小时制）'), 'err'); bd.querySelector('#ef-time-end-custom').focus(); return; }
    const startM = parseHM(time), endM = parseHM(time_end);
    if (time_end && startM !== null && endM !== null && endM <= startM) {
      toast(copyText('home.entry_end_order', {}, '预期结束时间必须晚于开会时间'), 'err'); bd.querySelector('#ef-time-end-custom').focus(); return;
    }
    if (!location) { toast(copyText('home.entry_location_required', {}, '请填写开会地点'), 'err'); bd.querySelector('#ef-loc').focus(); return; }
    if (!org_unit && !org_person) { toast(copyText('home.entry_organizer_required', {}, '请填写主办单位（或主办人）'), 'err'); bd.querySelector('#ef-org-unit').focus(); return; }
    const day = parseInt(bd.querySelector('#ef-day').value, 10);

    // 保存成功后才关闭弹窗（由 onSave 的 done 回调触发），失败时保留已填内容
    onSave({ day, period, time, time_end, title, location, participants,
             org_unit, org_person, remark, label, seq: e.seq ?? 0 },
           () => closeModal(bd));
  }
}

/* 会议详情（只读）：外观与填写页面一致，但不可编辑（电脑/手机通用，点卡片放大查看） */
const WEEKDAY_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function splitOrganizerDetail(e) {
  let unit = e.org_unit || '', person = e.org_person || '';
  if (!unit && !person && e.organizer) {
    const m = e.organizer.match(/^([\u4e00-\u9fff]{1,10}(?:部|处|科|室|中心|组|委|局|队))([\u4e00-\u9fff]{2,4})主办$/);
    if (m) { unit = m[1]; person = m[2]; }
    else unit = e.organizer.replace(/主办$/, '');
  }
  return { unit, person };
}

export function openEntryDetail(entry, days = []) {
  const isFlex = entry.flex === true;
  const dayName = (days && entry.day && days[entry.day - 1]?.name) || WEEKDAY_CN[(entry.day - 1) % 7] || '';
  const periodName = copyText(entry.period === 'am' ? 'home.period_am' : 'home.period_pm', {}, entry.period === 'am' ? '上午' : '下午');
  const { unit, person } = splitOrganizerDetail(entry);
  const rows = [];
  if (!isFlex) {
    rows.push(['home.entry_weekday', dayName], ['home.entry_period', periodName], ['home.entry_time', entry.time], ['home.entry_end_time', entry.time_end]);
  }
  rows.push(['home.entry_detail_title_label', entry.title], ['home.entry_detail_label', entry.label], ['home.entry_detail_location', entry.location],
            ['home.entry_detail_participants', entry.participants], ['home.entry_detail_org_unit', unit], ['home.entry_detail_org_person', person], ['home.entry_detail_remark', entry.remark]);
  const filtered = rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
  const body = filtered.map(([labelKey, val]) => `
    <div class="form-item full">
      <label>${copyText(labelKey, {}, labelKey)}</label>
      <div class="ro-val">${esc(val)}</div>
    </div>`).join('');
  const head = isFlex
    ? `${copyText('home.entry_detail_flex_title', {}, '不定期会议详情')}${entry.title ? ` · ${copyEsc(entry.title)}` : ''}`
    : copyText('home.entry_detail_title', { day: dayName, period: periodName, time: entry.time || '' }, '会议详情 · {day}{period} {time}');
  openModal(head,
    `<div class="form-grid">${body || `<span style="color:var(--text-3)">${copyText('home.entry_detail_empty', {}, '（无内容）')}</span>`}</div>`,
    `<button class="btn" data-close>关闭</button>`);
  // 底部“关闭”按钮由 openModal 统一绑定（所有 data-close 均可关闭），无需额外处理
}
