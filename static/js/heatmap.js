/* 全年热力图：按日期顺序排列，按月/年划分，颜色深浅表示当日会议场次。
   data: {start, end, max, days:[{date,count}]}，year 为要展示的年份。 */
import { getTheme } from './ui.js?v=10';
import { t, escapeCopy } from './copy.js?v=2';

const MONTH_DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// 图例色板与 CSS 中的热力格子颜色保持一致（深浅色各一套）
const COLORS_LIGHT = ['#ebedf0', '#c6e3f4', '#82b8e6', '#3d87cf', '#1a5bab', '#0b3870'];
const COLORS_DARK = ['#1d2938', '#1e3a5f', '#2c5282', '#3d7bc4', '#5b9be0', '#8fc1f0'];

function daysInMonth(y, m) {
  return (m === 1 && ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0)) ? 29 : MONTH_DIM[m];
}

export function renderYearHeatmap(container, data, year) {
  const counts = {};
  (data.days || []).forEach(d => { counts[d.date] = d.count; });
  const max = data.max || 0;
  const lvl = (c) => c <= 0 ? 0 : Math.min(5, Math.ceil(c / Math.max(1, max) * 5));
  const pad = (n) => String(n).padStart(2, '0');

  let html = '<div class="hm-year">';
  for (let m = 0; m < 12; m++) {
    const dim = daysInMonth(year, m);
    let cells = '';
    for (let d = 1; d <= dim; d++) {
      const ds = `${year}-${pad(m + 1)}-${pad(d)}`;
      const c = counts[ds] || 0;
      const title = escapeCopy(t('stats.heatmap_cell_title', { date: ds, count: c }, `${ds} · ${c} 场会议`));
      cells += `<div class="hm-cell" data-lvl="${lvl(c)}" data-date="${ds}" data-count="${c}"
                     title="${title}"></div>`;
    }
    html += `<div class="hm-month"><span class="hm-mon">${escapeCopy(t('stats.heatmap_month', { month: m + 1 }, `${m + 1}月`))}</span>
             <div class="hm-days">${cells}</div></div>`;
  }
  html += '</div>';

  const colors = getTheme() === 'dark' ? COLORS_DARK : COLORS_LIGHT;
  html += `<div class="hm-legend">
    <span>${escapeCopy(t('stats.heatmap_legend', { year, max }, `${year} 年 · 单日最多 ${max} 场 · 颜色越深会议越多（悬停查看日期）`))}</span>
    <span style="margin-left:auto">${escapeCopy(t('stats.heatmap_less', {}, '少'))}</span>
    ${colors.map(c => `<span style="width:11px;height:11px;border-radius:3px;background:${c};display:inline-block"></span>`).join('')}
    <span>${escapeCopy(t('stats.heatmap_more', {}, '多'))}</span>
  </div>`;
  container.innerHTML = html;
  return { year, max, cells: container.querySelectorAll('.hm-cell').length };
}
