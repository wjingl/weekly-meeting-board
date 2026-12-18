/* 纸质汇表 PDF 一键导出 + CSV 导入（Excel 填表导回） */
import API from './api.js';
import { ICON, toast, openModal, closeModal, esc } from './ui.js';
import { setupQuickDropdown } from './edit.js?v=12';
import { openPdfViewer } from './viewer.js?v=3';
import { t, escapeCopy } from './copy.js?v=2';

const copyText = (key, vars = {}, fallback = key) => t(key, vars, fallback);
const copyHTML = (key, vars = {}, fallback = key) => escapeCopy(copyText(key, vars, fallback));
const JSON_PLACEHOLDER = '{"id":"2026-08-10","note":"…","prepared_by":"…","entries":[…]}';

function fmtCN(d) {
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/* ---------------- 纸质汇表 PDF 导出 ---------------- */
export async function openPaperExport(week) {
  let cfg = {};
  try { cfg = await API.get('/api/paper-config'); } catch { /* 配置读取失败不影响导出 */ }
  const d0 = String(week.days[0].date).split('-').map(Number);
  const d6 = String(week.days[6].date).split('-').map(Number);
  const placeholderWeek = `${d0[0]}年${d0[1]}月${d0[2]}日 — ${d6[1]}月${d6[2]}日`;
  const placeholderDate = fmtCN(new Date());

  const bd = openModal(copyText('paper.export_title', {}, '导出纸质汇表 PDF'),
    `<div class="form-grid">
      <div class="form-item"><label>${copyHTML('paper.left_top_label', {}, '左上角文字')}</label>
        <input id="pp-left" class="field" placeholder="${copyHTML('paper.left_top_placeholder', {}, '左上角单位 / 说明')}" value="${esc(cfg.left_top || '')}"></div>
      <div class="form-item"><label>${copyHTML('paper.title_label', {}, '正标题')}</label>
        <input id="pp-title" class="field" placeholder="${copyHTML('paper.title_placeholder', {}, '正标题')}" value="${esc(cfg.title || '')}"></div>
      <div class="form-item"><label>${copyHTML('paper.week_label', {}, '周日期（留空自动）')}</label>
        <input id="pp-week" class="field" placeholder="${esc(placeholderWeek)}" value="${esc(cfg.week_text || '')}"></div>
      <div class="form-item"><label>${copyHTML('paper.date_label', {}, '制表日期（留空自动今天）')}</label>
        <input id="pp-date" class="field" placeholder="${esc(placeholderDate)}" value="${esc(cfg.prepared_date || '')}"></div>
      <div class="form-item full"><label>${copyHTML('paper.remark_label', {}, '左下角备注')}</label>
        <textarea id="pp-remark" class="field" rows="2" placeholder="${copyHTML('paper.remark_placeholder', {}, '备注内容')}">${esc(cfg.remark || '')}</textarea></div>
      <div class="form-item full"><label>${copyHTML('paper.footer_label', {}, '右下角文字')}</label>
        <input id="pp-foot" class="field" placeholder="${copyHTML('paper.footer_placeholder', {}, '如：制表人：＿＿＿　审批人：＿＿＿')}" value="${esc(cfg.footer_right || '')}"></div>
    </div>
    <div class="hint">${copyHTML('paper.export_hint', {}, '文字默认保存在配置文件 data/paper_config.json（非 .env）；此处修改后「生成 PDF」会自动保存为下次默认值（需登录）。')}</div>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn primary" id="pp-go">${ICON.download} 生成 PDF</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);

  // 各文字输入框支持「常用快捷选择」下拉（可收藏/管理，与会议表单一致）
  [[bd.querySelector('#pp-left'), 'left_top', copyText('paper.left_top_label', {}, '左上角文字')],
   [bd.querySelector('#pp-title'), 'title', copyText('paper.title_label', {}, '正标题')],
   [bd.querySelector('#pp-remark'), 'remark', copyText('paper.remark_label', {}, '备注')],
   [bd.querySelector('#pp-foot'), 'footer_right', copyText('paper.footer_label', {}, '右下角文字')]].forEach(([inp, field, label]) => {
    if (inp) setupQuickDropdown(inp, field, label);
  });

  const collect = () => ({
    left_top: bd.querySelector('#pp-left').value.trim(),
    title: bd.querySelector('#pp-title').value.trim(),
    week_text: bd.querySelector('#pp-week').value.trim(),
    prepared_date: bd.querySelector('#pp-date').value.trim(),
    remark: bd.querySelector('#pp-remark').value,
    footer_right: bd.querySelector('#pp-foot').value.trim(),
  });

  bd.querySelector('#pp-go').onclick = async () => {
    const v = collect();
    if (!v.title) { toast(copyText('paper.title_required', {}, '请填写正标题'), 'err'); bd.querySelector('#pp-title').focus(); return; }
    if (API.user()) {
      try { await API.put('/api/paper-config', v); } catch { /* 保存失败不阻塞导出 */ }
    }
    const q = new URLSearchParams();
    Object.entries(v).forEach(([k, x]) => { if (x) q.set(k, x); });
    const url = `/api/export/weeks/${week.id}.pdf?${q.toString()}`;
    if (window.matchMedia('(max-width: 640px)').matches) {
      // 手机端：生成后直接全屏查看（图片查看器式，可捏合缩放）
      closeModal(bd);
      openPdfViewer(url, copyText('home.pdf_view_title', {}, '纸质汇表 · 全屏查看'));
      toast(copyText('paper.generated_mobile', {}, 'PDF 已生成，可捏合缩放查看'));
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = `纸质汇表-${week.days[0].date}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast(copyText('paper.generated_download', {}, 'PDF 已生成，请查收下载'));
    }
  };
}

/* ---------------- JSON 导入（独立入口，导出文件导回） ---------------- */
export function openJsonImport() {
  const bd = openModal(copyText('paper.json_import_title', {}, '导入 JSON（导出文件导回）'),
    `<div class="form-item"><label>${copyHTML('paper.json_file_label', {}, '选择 JSON 文件（.json）')}</label>
       <input type="file" id="ji-file" accept=".json,application/json,.txt" class="field"></div>
     <div class="form-item"><label>${copyHTML('paper.json_paste_label', {}, '或直接粘贴 JSON（整周数据）')}</label>
       <textarea id="ji-text" class="field" rows="7" placeholder='${copyHTML("paper.json_placeholder", {}, JSON_PLACEHOLDER)}'></textarea></div>
     <div class="hint" id="ji-info">${copyHTML('paper.json_hint', {}, '格式参照「导出 JSON」：id 为周一日期、entries 为会议数组；导入覆盖该周全部会议并生成一条修改记录（不改变当前周）。')}</div>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn primary" id="ji-go">${ICON.check} 解析并导入</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  const fileEl = bd.querySelector('#ji-file');
  const textEl = bd.querySelector('#ji-text');
  fileEl.addEventListener('change', async () => {
    const f = fileEl.files[0];
    if (!f) return;
    try {
      textEl.value = await f.text();
      toast(copyText('paper.file_read', { name: f.name, size: f.size }, `已读取 ${f.name}（${f.size} 字节），请点击「解析并导入」`));
    } catch (e) { toast(copyText('paper.file_read_error', { message: e.message }, '读取文件失败：{message}'), 'err'); }
  });
  bd.querySelector('#ji-go').onclick = async () => {
    const txt = textEl.value.trim();
    if (!txt) { toast(copyText('paper.content_required', {}, '请先选择文件或粘贴内容'), 'err'); return; }
    const btn = bd.querySelector('#ji-go');
    const info = bd.querySelector('#ji-info');
    btn.disabled = true;
    try {
      const r = await API.post('/api/weeks/import-json', { data: txt });
      toast(copyText('paper.import_success', { imported: r.imported, week: r.week_id }, `已导入 ${r.imported} 场会议 → 周 ${r.week_id}`));
      closeModal(bd);
      window.dispatchEvent(new Event('week-imported'));   // 刷新页面数据
    } catch (e) {
      info.textContent = e.message || copyText('paper.import_failed', {}, '导入失败');
      info.style.color = 'var(--red)';
      toast((e.message || copyText('paper.import_failed', {}, '导入失败')).split('\n')[0].slice(0, 60), 'err');
    } finally {
      btn.disabled = false;
    }
  };
}

/* ---------------- CSV 导入 ---------------- */
export function openCsvImport(weekId) {
  const bd = openModal(copyText('paper.csv_import_title', {}, '导入 CSV（Excel 填表导回）'),
    `<div class="form-item"><label>${copyHTML('paper.csv_file_label', {}, '选择 CSV 文件')}</label>
       <input type="file" id="ci-file" accept=".csv,text/csv,.txt" class="field"></div>
     <div class="form-item"><label>${copyHTML('paper.csv_paste_label', {}, '或直接粘贴 CSV 文本（含表头）')}</label>
       <textarea id="ci-text" class="field" rows="7" placeholder="${copyHTML('paper.csv_placeholder', {}, '日期,星期,时段,序号,开会时间,预期结束时间,会议标题,主要内容,开会地点,参与人员,主办单位,主办人,主办,备注')}"></textarea></div>
     <div class="hint" id="ci-info">${copyHTML('paper.csv_hint', {}, '格式参照「导出 CSV」：同一周内的日期，缺列可留空；导入会覆盖该周全部会议并生成一条修改记录。')}</div>`,
    `<button class="btn" data-cancel>取消</button>
     <button class="btn primary" id="ci-go">${ICON.check} 解析并导入</button>`);
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  const fileEl = bd.querySelector('#ci-file');
  const textEl = bd.querySelector('#ci-text');
  fileEl.addEventListener('change', async () => {
    const f = fileEl.files[0];
    if (!f) return;
    try {
      textEl.value = await f.text();
      toast(copyText('paper.file_read', { name: f.name, size: f.size }, `已读取 ${f.name}（${f.size} 字节），请点击「解析并导入」`));
    } catch (e) { toast(copyText('paper.file_read_error', { message: e.message }, '读取文件失败：{message}'), 'err'); }
  });
  bd.querySelector('#ci-go').onclick = async () => {
    const csv = textEl.value.trim();
    if (!csv) { toast(copyText('paper.content_required', {}, '请先选择文件或粘贴内容'), 'err'); return; }
    const btn = bd.querySelector('#ci-go');
    const info = bd.querySelector('#ci-info');
    btn.disabled = true;
    try {
      const r = await API.post('/api/weeks/import-csv', { csv });
      toast(copyText('paper.import_success', { imported: r.imported, week: r.week_id }, `已导入 ${r.imported} 场会议 → 周 ${r.week_id}`));
      closeModal(bd);
      window.dispatchEvent(new Event('week-imported'));   // 刷新页面数据
    } catch (e) {
      info.textContent = e.message || copyText('paper.import_failed', {}, '导入失败');
      info.style.color = 'var(--red)';
      toast((e.message || copyText('paper.import_failed', {}, '导入失败')).split('\n')[0].slice(0, 60), 'err');
    } finally {
      btn.disabled = false;
    }
  };
}
