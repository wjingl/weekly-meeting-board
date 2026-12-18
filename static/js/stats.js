/* 统计页：时间范围选择 + 全年热力图（年份切换）+ 独占一行的场次曲线
   + 其余分区默认折叠（点击标题/一键展开按钮展开）+ 词云置底 */
import { ICON, toast, initTheme, getTheme, toggleTheme, themeIcon } from './ui.js?v=10';
import { t, escapeCopy } from './copy.js?v=2';
import { openEntryDetail } from './edit.js?v=13';
import { renderYearHeatmap } from './heatmap.js?v=10';

const $ = (id) => document.getElementById(id);
const copyText = (key, vars = {}, fallback = key) => t(key, vars, fallback);
const copyHTML = (key, vars = {}, fallback = key) => escapeCopy(copyText(key, vars, fallback));

/* 数字展示：千分位 + 最多 1 位小数；空值显示 — */
const fmtN = (n) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('zh-CN', { maximumFractionDigits: 1 }));

const PALETTE = ['#2563eb', '#1d4ed8', '#3b82f6', '#60a5fa', '#93c5fd', '#0b2447',
  '#7c3aed', '#059669', '#d97706', '#dc2626', '#0891b2', '#64748b'];
const PALETTE_DARK = ['#60a5fa', '#93c5fd', '#38bdf8', '#a5b4fc', '#34d399', '#fbbf24',
  '#f472b6', '#fb923c', '#2dd4bf', '#f87171', '#818cf8', '#e2e8f0'];

const PRESETS = { '1m': 1, '3m': 3, '6m': 6, '12m': 12, 'all': 0 };

let charts = [];
let wcInitialized = false;
let lastWords = null;
let lastWordsVisible = false;

const state = {
  data: null,
  query: null,
  hmYear: new Date().getFullYear(),
  range: { mode: 'preset', key: '12m' },
};

/* ---------------- 主题 ---------------- */
function chartTheme() {
  const cs = getComputedStyle(document.documentElement);
  Chart.defaults.color = cs.getPropertyValue('--text-2').trim() || '#64748b';
  Chart.defaults.borderColor = cs.getPropertyValue('--border-soft').trim() || 'rgba(15,23,42,.06)';
}

function palette() { return getTheme() === 'dark' ? PALETTE_DARK : PALETTE; }

/* ---------------- 时间范围 ---------------- */
function rangeQuery() {
  const today = new Date();
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let start, end = fmt(today);
  if (state.range.mode === 'preset') {
    const months = PRESETS[state.range.key];
    if (months === 0) start = '2000-01-01';
    else { const d = new Date(today); d.setMonth(d.getMonth() - months); start = fmt(d); }
  } else {
    start = $('r-start').value || '2000-01-01';
    end = $('r-end').value || fmt(today);
    if (start > end) { toast(copyText('stats.range_error', {}, '起始日期不能晚于结束日期'), 'err'); return null; }
  }
  return `start=${start}&end=${end}`;
}

function setRangeInfo() {
  const q = rangeQuery();
  if (!q) return null;
  const sp = new URLSearchParams(q);
  $('r-info').textContent = copyText('stats.range_info', { start: sp.get('start'), end: sp.get('end') }, `统计区间：${sp.get('start')} ~ ${sp.get('end')}`);
  return q;
}

async function fetchJSON(p) {
  const res = await fetch(p);
  if (!res.ok) throw new Error(copyText('stats.load_error', { status: res.status }, `加载统计失败（${res.status}）`));
  return res.json();
}

/* ---------------- 数据加载 ---------------- */
async function loadAll() {
  const q = setRangeInfo();
  if (q === null) return;
  $('r-info').textContent = $('r-info').textContent + copyText('stats.loading', {}, '（加载中…）');
  const urlOf = (path, extra = '') => `/api/stats/${path}?${[q, extra].filter(Boolean).join('&')}`;
  try {
    const [ov, times, orgs, locs, parts, depts, words, dur] = await Promise.all([
      fetchJSON(urlOf('overview')),
      fetchJSON(urlOf('times')),
      fetchJSON(urlOf('organizers', 'limit=12')),
      fetchJSON(urlOf('locations', 'limit=12')),
      fetchJSON(urlOf('participants', 'limit=14')),
      fetchJSON(urlOf('departments', 'limit=14')),
      fetchJSON(urlOf('words')),
      fetchJSON(urlOf('duration')),
    ]);
    state.data = { ov, times, orgs, locs, parts, depts, words, dur };
    chartTheme();
    renderTrend(ov);
    renderVisible();
    loadHeatmap(); // 独立于范围栏，按年份加载
    setRangeInfo();   // 恢复区间显示（去掉“加载中”）
  } catch (err) {
    toast(err.message, 'err');
    $('r-info').textContent = $('r-info').textContent.replace(copyText('stats.loading', {}, '（加载中…）'), copyText('stats.load_failed', {}, '（加载失败）'));
  }
}

async function loadHeatmap() {
  const y = state.hmYear;
  $('hm-year-label').textContent = `${y} 年`;
  const q = `start=${y}-01-01&end=${y}-12-31`;
  try {
    const hm = await fetchJSON(`/api/stats/heatmap?${q}`);
    renderYearHeatmap($('heatmap'), hm, y);
  } catch (err) { toast(err.message, 'err'); }
}

/* 渲染当前已展开的分区 */
function renderVisible() {
  const d = state.data;
  if ($('acc-summary').classList.contains('open')) renderSummary(d.ov);
  if ($('acc-charts').classList.contains('open')) renderCharts(d);
  if ($('acc-wc').classList.contains('open')) renderWordCloud($('wordcloud'), d.words);
}

/* ---------------- 总览卡片 ---------------- */
function renderSummary(ov) {
  const ov_dur = state.data?.dur;
  const hour = ov.busiest_hour == null ? '—' : copyText('stats.card_hour_value', { hour: ov.busiest_hour }, `${ov.busiest_hour}:00 左右`);
  const am = ov.am_pm?.am || 0, pm = ov.am_pm?.pm || 0;
  const set = (id, v, sub) => { $(id).querySelector('.s-value').textContent = v; if (sub !== undefined) $(id).querySelector('.s-sub').textContent = sub; };
  set('c-total', fmtN(ov.total_entries), copyText('stats.card_total_weeks', { weeks: fmtN(ov.total_weeks) }, `共 ${fmtN(ov.total_weeks)} 个有数据的周`));
  set('c-avg', fmtN(ov.avg_per_week), copyText('stats.card_avg_sub', {}, '平均每周场次'));
  set('c-hour', hour, copyText('stats.card_hour_sub', {}, '会议最集中的时段'));
  set('c-org', ov.top_organizer || '—', copyText('stats.card_org_sub', {}, '主办次数最多'));
  set('c-loc', ov.top_location || '—', copyText('stats.card_loc_sub', {}, '使用最频繁的地点'));
  set('c-ap', `${fmtN(am)} / ${fmtN(pm)}`, copyText('stats.card_ampm_sub', { am: fmtN(am), pm: fmtN(pm) }, `上午 ${fmtN(am)} · 下午 ${fmtN(pm)}`));
  set('c-dur', ov_dur ? copyText('stats.card_duration_value', { minutes: fmtN(ov_dur.avg_min) }, `${fmtN(ov_dur.avg_min)} 分钟`) : '—',
      ov_dur ? copyText('stats.card_duration_sub', { total: fmtN(ov_dur.total), min: fmtN(ov_dur.min_min), max: fmtN(ov_dur.max_min) }, `共 ${fmtN(ov_dur.total)} 场 · 最短 ${fmtN(ov_dur.min_min)} / 最长 ${fmtN(ov_dur.max_min)} 分钟`) : '');
}

/* ---------------- 图表 ---------------- */
function renderTrend(ov) {
  newChart('trend-chart', 'line', {
    labels: (ov.weekly_trend || []).map(([w]) => w.slice(5).replace('-', '/')),
    datasets: [{
      data: (ov.weekly_trend || []).map(([, c]) => c),
      borderColor: getTheme() === 'dark' ? '#60a5fa' : '#2563eb',
      backgroundColor: getTheme() === 'dark' ? 'rgba(96,165,250,.12)' : 'rgba(37,99,235,.08)',
      fill: true, tension: .35, pointRadius: 3, pointBackgroundColor: getTheme() === 'dark' ? '#60a5fa' : '#2563eb', borderWidth: 2,
    }],
  }, baseOpts(copyText('stats.chart_trend_title', {}, '每周会议场次趋势'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_week', {}, '周')));
}

function renderCharts(d) {
  renderTimes(d.times);
  renderDuration(d.dur);
  renderAmPm(d.ov);
  renderDayDist(d.ov.day_distribution);
  renderTop('org-chart', d.orgs, copyText('stats.chart_org_title', {}, '主办人 Top（部门+姓名）'), copyText('stats.axis_count', {}, '场次'), true);
  renderTop('loc-chart', d.locs, copyText('stats.chart_location_title', {}, '会议地点 Top（多地点分别统计）'), copyText('stats.axis_count', {}, '场次'));
  renderTop('part-chart', d.parts, copyText('stats.chart_participant_title', {}, '参与单位/人员 Top'), copyText('stats.axis_count', {}, '场次'));
  renderTop('dept-chart', d.depts, copyText('stats.chart_department_title', {}, '部门出现次数（参与/主办）'), copyText('stats.axis_count', {}, '次'));
}

function renderDuration(dur) {
  if (!dur) return;
  newChart('endhour-chart', 'bar', {
    labels: dur.end_hours.map(x => `${String(x.hour).padStart(2, '0')}:00`),
    datasets: [{ data: dur.end_hours.map(x => x.count), backgroundColor: '#c4b5fd', hoverBackgroundColor: '#7c3aed', borderRadius: 5, maxBarThickness: 30 }],
  }, baseOpts(copyText('stats.chart_end_time_title', {}, '预期结束时间分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_end_hour', {}, '结束小时')));
  newChart('dur-chart', 'bar', {
    labels: dur.buckets.map(b => b.label),
    datasets: [{ data: dur.buckets.map(b => b.count), backgroundColor: '#fca5a5', hoverBackgroundColor: '#dc2626', borderRadius: 5, maxBarThickness: 40 }],
  }, baseOpts(copyText('stats.chart_duration_title', {}, '会议时长分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_duration', {}, '时长')));
  const unitLabels = dur.by_unit.map(u => `${u.name}(${u.count})`).reverse();
  newChart('durunit-chart', 'bar', {
    labels: unitLabels,
    datasets: [{ data: dur.by_unit.map(u => u.avg_min).reverse(), backgroundColor: '#a5b4fc', borderRadius: 4, maxBarThickness: 22 }],
  }, {
    indexAxis: 'y', responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: 'rgba(15,23,42,.05)' }, title: { display: true, text: copyText('stats.axis_avg_duration', {}, '平均时长(分钟)'), font: { size: 11 } } },
      y: { grid: { display: false }, ticks: { font: { size: 11.5 } } },
    },
  });
}

function renderTimes(times) {
  newChart('times-chart', 'bar', {
    labels: times.map(t => `${String(t.hour).padStart(2, '0')}:00`),
    datasets: [{ data: times.map(t => t.count), backgroundColor: '#93c5fd', hoverBackgroundColor: '#2563eb', borderRadius: 5, maxBarThickness: 30 }],
  }, baseOpts(copyText('stats.chart_times_title', {}, '开会时间分布'), copyText('stats.axis_meeting_count', {}, '会议场次'), copyText('stats.axis_hour', {}, '小时')));
}

function renderAmPm(ov) {
  newChart('ap-chart', 'doughnut', {
    labels: [copyText('stats.legend_morning', {}, '上午'), copyText('stats.legend_afternoon', {}, '下午')],
    datasets: [{ data: [ov.am_pm?.am || 0, ov.am_pm?.pm || 0], backgroundColor: ['#d97706', '#4f46e5'], borderWidth: 3, borderColor: getTheme() === 'dark' ? '#16202f' : '#fff' }],
  }, { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 14 } } } });
}

function renderDayDist(dayDist) {
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => copyText(`stats.weekday_${day}`, {}, ({ mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' })[day]));
  newChart('day-chart', 'bar', {
    labels: names,
    datasets: [{ data: dayDist, backgroundColor: dayDist.map((_, i) => i < 5 ? '#3b82f6' : '#cbd5e1'), borderRadius: 5, maxBarThickness: 38 }],
  }, baseOpts(copyText('stats.chart_workday_title', {}, '工作日分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_weekday', {}, '星期')));
}

function renderTop(id, list, title, yLabel, withDept = false) {
  const labels = list.map(x => withDept && x.dept ? `${x.name}（${x.dept}）` : x.name).reverse();
  const values = list.map(x => x.count).reverse();
  newChart(id, 'bar', {
    labels,
    datasets: [{ data: values, backgroundColor: palette().slice(0, Math.max(1, labels.length)).reverse(), borderRadius: 4, maxBarThickness: 22 }],
  }, {
    indexAxis: 'y', responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: 'rgba(15,23,42,.05)' }, title: { display: true, text: yLabel, font: { size: 11 } } },
      y: { grid: { display: false }, ticks: { font: { size: 11.5 } } },
    },
  });
}

function baseOpts(title, yLabel, xLabel) {
  return {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: false }, ticks: { maxRotation: 45, font: { size: 11 } } },
      y: { grid: { color: 'rgba(15,23,42,.05)' }, title: { display: true, text: yLabel, font: { size: 11 } } },
    },
  };
}

function newChart(id, type, data, options) {
  const canvas = $(id);
  const old = Chart.getChart(canvas);   // 同一画布复用前必须先销毁
  if (old) { old.destroy(); charts = charts.filter(c => c !== old); }
  charts.push(new Chart(canvas, { type, data, options }));
}

/* ---------------- 词云 ---------------- */
function renderWordCloud(container, words) {
  lastWords = words;
  if (!container.offsetParent) { lastWordsVisible = false; return; } // 折叠中，展开时再画
  lastWordsVisible = true;
  if (!window.WordCloud || !words || !words.length) { fallback(container, words); return; }
  const list = words.map(w => [w.text, w.value]);
  const size = Math.max(220, Math.min(760, container.clientWidth * 0.98));
  container.innerHTML = `<canvas width="${size}" height="360"></canvas>`;
  const canvas = container.querySelector('canvas');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#ffffff';
  WordCloud(canvas, {
    list, gridSize: 8,
    weightFactor: (w) => Math.max(11, Math.min(52, Math.pow(w, 0.72) * 15)),
    fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
    color: (w) => palette()[Math.abs(w.hashCode()) % palette().length],
    rotateRatio: 0, backgroundColor: bg,
    shrinkToFit: false,
  });
  if (!wcInitialized) {
    wcInitialized = true;
    let timer = null;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (container.isConnected && lastWordsVisible) renderWordCloud(container, lastWords);
      }, 300);
    });
  }
}

function fallback(container, words) {
  const list = words || [];
  container.innerHTML = `<div class="wc-fallback">${list.map(w =>
    `<span style="font-size:${Math.min(34, 10 + w.value * 2)}px">${esc(w.text)}</span>`).join('')}</div>`;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
String.prototype.hashCode = function () { let h = 0; for (let i = 0; i < this.length; i++) h = ((h << 5) - h + this.charCodeAt(i)) | 0; return h; };

/* ---------------- 范围栏 ---------------- */
function bindRange() {
  document.querySelectorAll('.chip[data-preset]').forEach(chip => {
    chip.onclick = () => {
      document.querySelectorAll('.chip[data-preset]').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.range = { mode: 'preset', key: chip.dataset.preset };
      loadAll();
    };
  });
  $('r-apply').onclick = () => {
    if (!$('r-start').value && !$('r-end').value) { toast(copyText('stats.range_required', {}, '请选择日期范围'), 'err'); return; }
    document.querySelectorAll('.chip[data-preset]').forEach(c => c.classList.remove('active'));
    state.range = { mode: 'custom' };
    loadAll();
  };
  $('r-end').addEventListener('change', () => { if ($('r-start').value) $('r-apply').click(); });
  $('r-start').addEventListener('change', () => { if ($('r-end').value) $('r-apply').click(); });
  const today = new Date();
  const d6 = new Date(today); d6.setMonth(d6.getMonth() - 6);
  $('r-start').value = `${d6.getFullYear()}-${String(d6.getMonth() + 1).padStart(2, '0')}-${String(d6.getDate()).padStart(2, '0')}`;
  $('r-end').value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

/* ---------------- 折叠区 ---------------- */
function bindAcc() {
  document.querySelectorAll('.acc-head').forEach(h => {
    h.tabIndex = 0;
    h.setAttribute('role', 'button');
    h.setAttribute('aria-expanded', 'false');
    const toggle = () => {
      const acc = h.closest('.acc');
      const open = acc.classList.toggle('open');
      h.setAttribute('aria-expanded', open ? 'true' : 'false');
      const key = h.dataset.acc;
      if (open && state.data) {
        if (key === 'summary') renderSummary(state.data.ov);
        if (key === 'charts') renderCharts(state.data);
        if (key === 'wc') renderWordCloud($('wordcloud'), state.data.words);
      }
      updateExpandBtn();
    };
    h.onclick = toggle;
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  });
  $('btn-expand').onclick = toggleAll;
}

function updateExpandBtn() {
  const allOpen = [...document.querySelectorAll('.acc')].every(a => a.classList.contains('open'));
  $('btn-expand').textContent = allOpen ? '全部收起' : '全部展开';
}

function toggleAll() {
  const wantOpen = ![...document.querySelectorAll('.acc')].every(a => a.classList.contains('open'));
  document.querySelectorAll('.acc').forEach(a => a.classList.toggle('open', wantOpen));
  if (wantOpen && state.data) {
    renderSummary(state.data.ov);
    renderCharts(state.data);
    renderWordCloud($('wordcloud'), state.data.words);
  }
  updateExpandBtn();
}

/* ---------------- 年份切换 ---------------- */
function bindHeatmapNav() {
  $('hm-prev').onclick = () => { state.hmYear--; loadHeatmap(); };
  $('hm-next').onclick = () => { state.hmYear++; loadHeatmap(); };
}

/* ---------------- 主题绑定 ---------------- */
function refreshDynamicCopy() {
  if (state.data) {
    renderSummary(state.data.ov);
    renderTrend(state.data.ov);
    if ($('acc-charts').classList.contains('open')) renderCharts(state.data);
    if ($('acc-wc').classList.contains('open')) renderWordCloud($('wordcloud'), state.data.words);
  }
  if (state.query) renderQueryResults(state.query.entries, state.query.total);
  if ($('heatmap').innerHTML) loadHeatmap();
}

function bindTheme() {
  initTheme();
  const btn = $('btn-theme');
  const renderIcon = () => { btn.innerHTML = themeIcon(); btn.title = getTheme() === 'dark' ? '切换到浅色模式' : '切换到深色模式'; };
  renderIcon();
  window.addEventListener('themechange', () => {
    renderIcon();
    chartTheme();
    if (!state.data) return;
    renderTrend(state.data.ov);
    if ($('acc-charts').classList.contains('open')) renderCharts(state.data);
    if ($('acc-wc').classList.contains('open')) renderWordCloud($('wordcloud'), state.data.words);
    if ($('heatmap').innerHTML) loadHeatmap();   // 图例/格子跟随深浅色主题
  });
  btn.onclick = () => { toggleTheme(); };
}

window.addEventListener('copychange', refreshDynamicCopy);
bindTheme();
bindRange();
bindAcc();
bindHeatmapNav();
bindQuery();
loadAll();

/* ---------- 细粒度查询 ---------- */
const Q_FIELDS = ['q-start', 'q-end', 'q-person', 'q-unit', 'q-loc', 'q-parts', 'q-keyword', 'q-mindur'];
const Q_NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => copyText(`stats.weekday_${day}`, {}, ({ mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' })[day]));

function bindQuery() {
  const t = new Date(), s0 = new Date(t); s0.setMonth(s0.getMonth() - 12);
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $('q-end').value = fmt(t); $('q-start').value = fmt(s0);
  $('q-run').onclick = runQuery;
  $('q-reset').onclick = () => { Q_FIELDS.forEach(i => $(i).value = ''); $('q-period').value = ''; resetQuery(); };
  document.querySelectorAll('#acc-qry input').forEach(i => {
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') runQuery(); });
  });
}

function resetQuery() {
  $('q-res-head').style.display = 'none';
  $('q-res-list').innerHTML = '';
}

function renderQueryResults(entries, total) {
  $('q-res-head').style.display = '';
  $('q-res-head').innerHTML = `<b>${copyHTML('stats.query_result_count', { total }, `共 ${total} 条`)}</b>
    <span style="color:var(--text-3);font-size:12px">${copyHTML('stats.query_result_hint', {}, '（点击任一条查看详情；下方为限定范围内的统计）')}</span>`;
  $('q-res-list').innerHTML = entries.length ? entries.map(e => `
    <div class="qry-item" data-i="${e.id}">
      <div class="q-date">${e.date} · ${Q_NAMES[(e.day - 1) % 7]} · ${copyHTML(e.period === 'am' ? 'stats.legend_morning' : 'stats.legend_afternoon', {}, e.period === 'am' ? '上午' : '下午')} ${esc(e.time)}</div>
      <div class="q-title">${esc(e.title) || copyHTML('stats.query_no_title', {}, '（无标题）')}</div>
      <div class="q-meta">${copyHTML('stats.query_location', { location: esc(e.location) || '—' }, `📍 ${esc(e.location) || '—'}`)} · ${copyHTML('stats.query_organizer', { organizer: `${esc(e.org_person || '')}${esc(e.org_unit || '')}` }, `主办：${esc(e.org_person || '')}${esc(e.org_unit || '')}`)} · ${copyHTML('stats.query_participants', { participants: esc((e.participants || '').slice(0, 30)) }, `参与：${esc((e.participants || '').slice(0, 30))}`)}</div>
    </div>`).join('') : `<span style="color:var(--text-3)">${copyHTML('stats.query_empty', {}, '无匹配结果')}</span>`;
  $('q-res-list').querySelectorAll('.qry-item').forEach(el => {
    el.onclick = () => openEntryDetail(entries.find(x => x.id === +el.dataset.i));
  });
  renderQueryStats(entries, total);
}

async function runQuery() {
  const p = new URLSearchParams();
  if ($('q-start').value) p.set('start', $('q-start').value);
  if ($('q-end').value) p.set('end', $('q-end').value);
  if ($('q-start').value && $('q-end').value && $('q-start').value > $('q-end').value) {
    toast(copyText('stats.query_range_error', {}, '查询起始日期不能晚于结束日期'), 'err'); return;
  }
  if ($('q-period').value) p.set('period', $('q-period').value);
  if ($('q-person').value.trim()) p.set('person', $('q-person').value.trim());
  if ($('q-unit').value.trim()) p.set('unit', $('q-unit').value.trim());
  if ($('q-loc').value.trim()) p.set('location', $('q-loc').value.trim());
  if ($('q-parts').value.trim()) p.set('participant', $('q-parts').value.trim());
  if ($('q-keyword').value.trim()) p.set('keyword', $('q-keyword').value.trim());
  if ($('q-mindur').value) p.set('min_dur', $('q-mindur').value);
  p.set('limit', '2000');   // 取足量结果，统计图基于全部匹配数据
  try {
    const d = await fetchJSON('/api/stats/query?' + p.toString());
    state.query = { entries: d.entries, total: d.total };
    renderQueryResults(d.entries, d.total);
  } catch (err) { toast(err.message, 'err'); }
}

/* ---------- 细粒度查询结果统计（与完整统计内容一致，仅限定在查询范围） ---------- */
function aggMeetings(entries) {
  const hm = (t) => { const m = String(t || '').match(/(\d{1,2})[:：](\d{1,2})/); return m ? +m[1] * 60 + +m[2] : null; };
  const split = (s) => String(s || '').split(/[、,，]/).map(x => x.trim()).filter(Boolean);
  const a = { weeks: new Set(), hours: {}, days: {}, ampm: { am: 0, pm: 0 },
             persons: {}, units: {}, locs: {}, parts: {}, endH: {}, durs: [] };
  for (const e of entries) {
    a.weeks.add(e.week_id || String(e.date).slice(0, 10));
    const s = hm(e.time);
    if (s != null) { const h = Math.floor(s / 60); a.hours[h] = (a.hours[h] || 0) + 1; }
    a.days[e.day] = (a.days[e.day] || 0) + 1;
    a.ampm[e.period] = (a.ampm[e.period] || 0) + 1;
    // 主办人 / 主办单位 分开统计
    a.persons[e.org_person || '未填写'] = (a.persons[e.org_person || '未填写'] || 0) + 1;
    a.units[e.org_unit || '未填写'] = (a.units[e.org_unit || '未填写'] || 0) + 1;
    split(e.location).forEach(x => a.locs[x] = (a.locs[x] || 0) + 1);
    split(e.participants).forEach(x => a.parts[x] = (a.parts[x] || 0) + 1);
    const en = hm(e.time_end);
    if (en != null) { const h = Math.floor(en / 60); a.endH[h] = (a.endH[h] || 0) + 1; }
    const ds = hm(e.time), de = hm(e.time_end);
    if (ds != null && de != null && de > ds) a.durs.push(de - ds);
  }
  return a;
}
function topN(obj, n) {
  return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
}

function renderQueryStats(entries, total) {
  const a = aggMeetings(entries);
  const weeksN = a.weeks.size;
  const busiest = Object.entries(a.hours).sort((x, y) => y[1] - x[1])[0];
  const topOrg = topN(a.persons, 1)[0], topLoc = topN(a.locs, 1)[0];
  const avgDur = a.durs.length ? a.durs.reduce((x, y) => x + y, 0) / a.durs.length : null;
  const am = a.ampm.am || 0, pm = a.ampm.pm || 0;
  const card = (label, val, sub) => `<div class="card stat-card"><div class="s-label">${label}</div><div class="s-value">${val}</div><div class="s-sub">${sub || ''}</div></div>`;
  const sw = $('qry-stats');
  sw.style.display = '';
  sw.innerHTML = `<div class="stat-cards">
    ${card(copyText('stats.query_matched_label', {}, '📊 匹配场次'), fmtN(entries.length), total > entries.length ? copyText('stats.query_matched_total', { total: fmtN(total), count: fmtN(entries.length) }, `共 ${fmtN(total)} 条（统计基于已返回 ${fmtN(entries.length)} 条）`) : copyText('stats.query_matched_weeks', { weeks: fmtN(weeksN) }, `共 ${fmtN(weeksN)} 个有数据的周`))}
    ${card(copyText('stats.query_weekly_avg_label', {}, '📅 周均场次'), fmtN(weeksN ? entries.length / weeksN : 0), copyText('stats.query_weeks', { weeks: weeksN }, `${weeksN} 周`))}
    ${card(copyText('stats.query_busiest_label', {}, '⏰ 最忙时段'), busiest ? copyText('stats.card_hour_value', { hour: busiest[0] }, `${busiest[0]}:00 左右`) : '—', busiest ? copyText('stats.query_occurrences', { count: busiest[1] }, `${busiest[1]} 场`) : '')}
    ${card(copyText('stats.query_top_org_label', {}, '🏆 主办最多'), topOrg ? esc(topOrg.name) : '—', topOrg ? copyText('stats.query_times', { count: topOrg.count }, `${topOrg.count} 次`) : '')}
    ${card(copyText('stats.query_top_location_label', {}, '📍 最常用地点'), topLoc ? esc(topLoc.name) : '—', topLoc ? copyText('stats.query_times', { count: topLoc.count }, `${topLoc.count} 次`) : '')}
    ${card(copyText('stats.query_ampm_label', {}, '☀️/🌙 上下午'), `${fmtN(am)} / ${fmtN(pm)}`, copyText('stats.card_ampm_sub', { am: fmtN(am), pm: fmtN(pm) }, `上午 ${fmtN(am)} · 下午 ${fmtN(pm)}`))}
    ${card(copyText('stats.query_duration_label', {}, '⏱ 平均时长'), avgDur == null ? '—' : copyText('stats.card_duration_value', { minutes: fmtN(avgDur) }, `${fmtN(avgDur)} 分钟`), copyText('stats.query_duration_count', { count: a.durs.length }, `${a.durs.length} 场有时长`))}
  </div>`;

  const cw = $('qry-charts');
  if (!entries.length) { cw.style.display = 'none'; return; }
  const mkBox = (id, title) => `<div class="card chart-card"><h3>${title}</h3><div class="chart-box"><canvas id="${id}" height="240"></canvas></div></div>`;
  cw.style.display = '';
  cw.innerHTML = `<div class="chart-grid">${[
    mkBox('q-trend-chart', copyText('stats.query_chart_trend', {}, '📈 周趋势（查询范围）')),
    mkBox('q-times-chart', copyText('stats.query_chart_times', {}, '⏰ 开会时间分布')),
    mkBox('q-ap-chart', copyText('stats.query_chart_ampm', {}, '☀️/🌙 上下午占比')),
    mkBox('q-day-chart', copyText('stats.query_chart_workday', {}, '🗓 工作日分布')),
    mkBox('q-org-chart', copyText('stats.chart_query_org_title', {}, '🏆 主办人 Top')),
    mkBox('q-unit-chart', copyText('stats.chart_query_unit_title', {}, '🏛 主办单位 Top')),
    mkBox('q-loc-chart', copyText('stats.chart_query_location_title', {}, '📍 地点 Top')),
    mkBox('q-part-chart', copyText('stats.chart_query_participant_title', {}, '👥 参与 Top')),
    mkBox('q-dur-chart', copyText('stats.chart_duration_title', {}, '📏 时长分布')),
    mkBox('q-endhour-chart', copyText('stats.query_chart_end_time', {}, '⏰ 预期结束时间分布')),
  ].join('')}</div>`;
  const wm = {};
  entries.forEach(e => { const wk = e.week_id || String(e.date).slice(0, 10); wm[wk] = (wm[wk] || 0) + 1; });
  const wl = Object.entries(wm).sort();
  newChart('q-trend-chart', 'line', {
    labels: wl.map(([w]) => w.slice(5).replace('-', '/')),
    datasets: [{ data: wl.map(([, c]) => c), borderColor: getTheme() === 'dark' ? '#60a5fa' : '#2563eb',
      backgroundColor: getTheme() === 'dark' ? 'rgba(96,165,250,.12)' : 'rgba(37,99,235,.08)',
      fill: true, tension: .35, pointRadius: 3, borderWidth: 2 }],
  }, baseOpts(copyText('stats.chart_query_trend_title', {}, '周趋势'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_week', {}, '周')));
  const hrs = Array.from({ length: 24 }, (_, h) => a.hours[h] || 0);
  newChart('q-times-chart', 'bar', { labels: hrs.map((_, h) => `${String(h).padStart(2, '0')}:00`),
    datasets: [{ data: hrs, backgroundColor: '#93c5fd', hoverBackgroundColor: '#2563eb', borderRadius: 5, maxBarThickness: 30 }] },
    baseOpts(copyText('stats.chart_times_title', {}, '开会时间分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_hour', {}, '小时')));
  newChart('q-ap-chart', 'doughnut', { labels: [copyText('stats.legend_morning', {}, '上午'), copyText('stats.legend_afternoon', {}, '下午')],
    datasets: [{ data: [am, pm], backgroundColor: ['#d97706', '#4f46e5'], borderWidth: 3, borderColor: getTheme() === 'dark' ? '#16202f' : '#fff' }] },
    { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 14 } } } });
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(day => copyText(`stats.weekday_${day}`, {}, ({ mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' })[day]));
  newChart('q-day-chart', 'bar', { labels: names,
    datasets: [{ data: names.map((_, i) => a.days[i + 1] || 0), backgroundColor: names.map((_, i) => i < 5 ? '#3b82f6' : '#cbd5e1'), borderRadius: 5, maxBarThickness: 38 }] },
    baseOpts(copyText('stats.chart_workday_title', {}, '工作日分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_weekday', {}, '星期')));
  renderQTop('q-org-chart', topN(a.persons, 12), copyText('stats.chart_query_org_title', {}, '主办人 Top'), copyText('stats.axis_count', {}, '场次'));
  renderQTop('q-unit-chart', topN(a.units, 12), copyText('stats.chart_query_unit_title', {}, '主办单位 Top'), copyText('stats.axis_count', {}, '场次'));
  renderQTop('q-loc-chart', topN(a.locs, 12), copyText('stats.chart_query_location_title', {}, '地点 Top'), copyText('stats.axis_count', {}, '场次'));
  renderQTop('q-part-chart', topN(a.parts, 14), copyText('stats.chart_query_participant_title', {}, '参与 Top'), copyText('stats.axis_count', {}, '次数'));
  const blabels = ['30', '60', '90', '120', '180', 'over_180'].map(k => copyText(`stats.duration_bucket_${k}`, {}, ({ 30: '≤30分', 60: '30-60分', 90: '60-90分', 120: '90-120分', 180: '2-3小时', over_180: '>3小时' })[k]));
  const bounds = [[0, 30], [30, 60], [60, 90], [90, 120], [120, 180], [180, 99999]];
  const bcounts = bounds.map(([lo, hi]) => a.durs.filter(d => d >= lo && d < hi).length);
  newChart('q-dur-chart', 'bar', { labels: blabels,
    datasets: [{ data: bcounts, backgroundColor: '#fca5a5', hoverBackgroundColor: '#dc2626', borderRadius: 5, maxBarThickness: 40 }] },
    baseOpts(copyText('stats.chart_duration_title', {}, '时长分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_duration', {}, '时长')));
  const eh = Array.from({ length: 24 }, (_, h) => a.endH[h] || 0);
  newChart('q-endhour-chart', 'bar', { labels: eh.map((_, h) => `${String(h).padStart(2, '0')}:00`),
    datasets: [{ data: eh, backgroundColor: '#c4b5fd', hoverBackgroundColor: '#7c3aed', borderRadius: 5, maxBarThickness: 30 }] },
    baseOpts(copyText('stats.chart_end_time_title', {}, '预期结束时间分布'), copyText('stats.axis_count', {}, '场次'), copyText('stats.axis_end_hour', {}, '结束小时')));
}

function renderQTop(id, list, title, yLabel) {
  const labels = list.map(x => x.name).reverse();
  const values = list.map(x => x.count).reverse();
  newChart(id, 'bar', { labels, datasets: [{ data: values, backgroundColor: palette().slice(0, Math.max(1, labels.length)).reverse(), borderRadius: 4, maxBarThickness: 22 }] },
    { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
      scales: { x: { grid: { color: 'rgba(15,23,42,.05)' }, title: { display: true, text: yLabel, font: { size: 11 } } },
                y: { grid: { display: false }, ticks: { font: { size: 11.5 } } } } });
}