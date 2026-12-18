/* 二维码跨网同步（QR 传输）：管理员把"当周全部数据"编码为动画二维码帧展示，
   对方（同网或跨隔离网系）扫码接收 → 解码 → 上传本服务器数据库并同步当前周。
   兼容手机/电脑；无摄像头时支持"粘贴文本"接收。
   帧协议：WQR1|<总帧数>|<帧序号(0起)>|<crc32(8位hex)>|<base64分片>   */
import API from './api.js?v=10';
import { ICON, toast, openModal, esc } from './ui.js?v=10';
import { t, escapeCopy } from './copy.js?v=2';

const copyText = (key, vars = {}, fallback = key) => t(key, vars, fallback);
const copyHTML = (key, vars = {}, fallback = key) => escapeCopy(copyText(key, vars, fallback));

const CHUNK = 600;   // 每帧承载的 base64 字符数（控制二维码版本与清晰度）
const FRAME_PREFIX = 'WQR1|';

/* ---------- 协议核心（纯函数，便于测试） ---------- */
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
export function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
// 分块编码：超大 payload（数十万字节）也不触发 String.fromCharCode 调用栈上限
const b64enc = (bytes) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
};
const b64dec = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function encodeFrames(payloadStr) {
  const bytes = new TextEncoder().encode(payloadStr);
  const crc = crc32(bytes).toString(16).padStart(8, '0');
  const b64 = b64enc(bytes);
  const total = Math.ceil(b64.length / CHUNK);
  const frames = [];
  for (let i = 0; i < total; i++) {
    frames.push(`${FRAME_PREFIX}${total}|${i}|${crc}|${b64.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  }
  return frames;
}

export function decodeFrames(frameTexts) {
  const chunks = new Map();
  let total = 0, crc = '';
  for (const line of frameTexts) {
    const t = line.trim();
    if (!t.startsWith(FRAME_PREFIX)) continue;
    const parts = t.split('|');
    if (parts.length !== 5) continue;
    const [, n, idx, c, data] = parts;
    if (chunks.has(idx)) continue;
    total = Math.max(total, parseInt(n, 10) || 0);
    crc = c;
    chunks.set(idx, data);
  }
  if (total === 0 || chunks.size < total) return { ok: false, got: chunks.size, total };
  let b64 = '';
  for (let i = 0; i < total; i++) {
    if (!chunks.has(String(i))) return { ok: false, got: chunks.size, total };
    b64 += chunks.get(String(i));
  }
  const bytes = b64dec(b64);
  if (crc32(bytes).toString(16).padStart(8, '0') !== crc) return { ok: false, got: chunks.size, total, crcError: true };
  const text = new TextDecoder().decode(bytes);
  try { return { ok: true, total, payload: JSON.parse(text) }; }
  catch { return { ok: false, got: chunks.size, total, jsonError: true }; }
}

/* ---------- 周工具 ---------- */
function fmtMonday(d) {
  const day = d.getDay(); const diff = (day === 0 ? 6 : day - 1);
  const m = new Date(d); m.setDate(m.getDate() - diff);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
}
function shiftWeek(id, days) {
  const [y, mo, dd] = id.split('-').map(Number);
  const d = new Date(y, mo - 1, dd); d.setDate(d.getDate() + days);
  return fmtMonday(d);
}

/* ---------- 弹窗（发送 / 接收） ---------- */
let senderTimer = null, receiverTimer = null, videoStream = null, scanCtx = null;
let currentFrames = [], frameIdx = 0;
let recvChunks = new Map(), recvTotal = 0, recvCrc = '';

async function ensureLibs() {
  const load = (src, check) => new Promise((res, rej) => {
    if (check()) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = () => (check() ? res() : rej(new Error(copyText('transfer.library_load_failed', { src }, `${src} 加载失败`))));
    s.onerror = () => rej(new Error(copyText('transfer.library_unavailable', { src }, `无法加载 ${src}`)));
    document.head.appendChild(s);
  });
  await load('/static/vendor/qrcode.js', () => typeof window.qrcode !== 'undefined');
  await load('/static/vendor/jsqr.js', () => typeof window.jsQR !== 'undefined');
}

export async function openTransfer() {
  try { await ensureLibs(); } catch (e) { toast(e.message, 'err'); return; }
  const bd = openModal(copyText('transfer.title', {}, '二维码跨网同步（QR 传输）'),
    `<div class="qr-tabs">
       <button class="qr-tab active" data-tab="send">发送（展示二维码）</button>
       <button class="qr-tab" data-tab="recv">接收（扫码 / 粘贴）</button>
     </div>
     <div id="qr-send" class="qr-panel">
       <div class="form-grid">
         <div class="form-item"><label>${copyHTML('transfer.week_label', {}, '要发送的周（按周选择）')}</label>
           <div class="qr-week-pick">
             <button type="button" class="btn sm icon" id="qr-week-prev" title="上一周" aria-label="上一周">◀</button>
             <select id="qr-week" class="field"></select>
             <button type="button" class="btn sm icon" id="qr-week-next" title="下一周" aria-label="下一周">▶</button>
           </div>
         </div>
         <div class="form-item"><label>${copyHTML('transfer.fps_label', {}, '帧率（每秒切换）')}</label>
           <select id="qr-fps" class="field">
             <option value="1">${copyHTML('transfer.fps_1', {}, '1 帧/秒（更稳）')}</option>
             <option value="2">${copyHTML('transfer.fps_2', {}, '2 帧/秒')}</option>
             <option value="3" selected>${copyHTML('transfer.fps_3', {}, '3 帧/秒（推荐）')}</option>
             <option value="5">${copyHTML('transfer.fps_5', {}, '5 帧/秒')}</option>
             <option value="8">${copyHTML('transfer.fps_8', {}, '8 帧/秒')}</option>
             <option value="10">${copyHTML('transfer.fps_10', {}, '10 帧/秒（更快）')}</option>
           </select></div>
       </div>
       <div class="qr-send-area">
         <div id="qr-canvas-box" class="qr-canvas-box">
           <div class="placeholder">${copyHTML('transfer.send_placeholder', {}, '点击「开始发送」生成二维码帧')}</div>
         </div>
         <div class="qr-status" id="qr-send-status">${copyHTML('transfer.send_initial_status', {}, '—')}</div>
       </div>
       <div class="qr-actions">
         <button class="btn primary" id="qr-send-start">${ICON.plus} 开始发送</button>
         <button class="btn" id="qr-send-stop" disabled>停止</button>
         <button class="btn" id="qr-copy-text" title="把数据复制为文本（无摄像头/离线接收用）">复制文本</button>
       </div>
       <div class="hint">${copyHTML('transfer.send_hint', {}, '接收方打开「接收」页扫码即可；跨网系（双方网络不通）时此方式可完成数据传播。帧率越高对方收齐越快，但单帧可读时间越短。')}</div>
     </div>
     <div id="qr-recv" class="qr-panel" style="display:none">
       <div class="qr-recv-area">
         <video id="qr-video" playsinline muted style="width:100%;max-height:260px;background:#000;border-radius:10px;display:none"></video>
         <canvas id="qr-scan" style="display:none"></canvas>
         <div class="qr-status" id="qr-recv-status">${copyHTML('transfer.recv_initial_status', {}, '未开始接收')}</div>
       </div>
       <div class="qr-actions">
         <button class="btn primary" id="qr-recv-start">开启摄像头扫码</button>
         <button class="btn" id="qr-recv-stop" disabled>停止</button>
         <span style="color:var(--text-3);font-size:12px">${copyHTML('transfer.camera_hint', {}, '（摄像头需 HTTPS 或本机访问；也可用下方粘贴方式）')}</span>
       </div>
       <div class="form-item" style="margin-top:10px"><label>${copyHTML('transfer.paste_label', {}, '手动粘贴（发送方点「复制文本」，或逐行粘贴二维码帧文本）')}</label>
         <textarea id="qr-paste" class="field" rows="4" placeholder='${copyHTML('transfer.paste_placeholder', {}, '可粘贴：完整 JSON（从发送方"复制文本"得到）\n或每行一条二维码帧（WQR1|...）')}'></textarea></div>
       <div class="qr-actions">
         <button class="btn primary" id="qr-import">${ICON.check} 解析并同步到服务器</button>
       </div>
     </div>`,
    `<button class="btn" data-close>关闭</button>`,
    () => closeTransfer(bd));   // 所有关闭路径（X / 底部按钮 / 遮罩 / Esc）都释放摄像头与定时器
  bd.querySelectorAll('.qr-tab').forEach(t => t.onclick = () => {
    bd.querySelectorAll('.qr-tab').forEach(x => x.classList.toggle('active', x === t));
    document.querySelectorAll('.qr-panel').forEach(p => p.style.display = 'none');
    bd.querySelector(t.dataset.tab === 'send' ? '#qr-send' : '#qr-recv').style.display = '';
    if (t.dataset.tab === 'recv') stopSender();
    else stopReceiver();
  });

  // 发送：周选择（周粒度：下拉 + 上/下一周）
  const meta = await API.get('/api/meta').catch(() => null);
  let selWeek = meta?.current_week_start || fmtMonday(new Date());
  const weekSel = bd.querySelector('#qr-week');
  const weeks = await API.get('/api/weeks').catch(() => []);
  const pad = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const labelOf = (id) => {
    const s = id.split('-'); const y = +s[0], m = +s[1], d = +s[2];
    const end = new Date(y, m - 1, d + 6);
    return copyHTML('transfer.week_option', { week: id, start_month: m, start_day: d, end_month: end.getMonth() + 1, end_day: end.getDate() }, `周 ${id}（${m}/${d} ~ ${end.getMonth() + 1}/${end.getDate()}）`);
  };
  const renderWeekSel = () => {
    const options = [...weeks.map(w => w.id), selWeek].filter((v, i, a) => a.indexOf(v) === i).sort();
    weekSel.innerHTML = options.map(id => `<option value="${esc(id)}" ${id === selWeek ? 'selected' : ''}>${labelOf(id)}</option>`).join('');
  };
  renderWeekSel();
  weekSel.onchange = () => { selWeek = weekSel.value; };
  bd.querySelector('#qr-week-prev').onclick = () => { selWeek = shiftWeek(selWeek, -7); renderWeekSel(); };
  bd.querySelector('#qr-week-next').onclick = () => { selWeek = shiftWeek(selWeek, 7); renderWeekSel(); };
  bd.querySelector('#qr-send-start').onclick = () => startSender(selWeek);
  bd.querySelector('#qr-send-stop').onclick = () => { stopSender(); bd.querySelector('#qr-send-start').disabled = false; };
  bd.querySelector('#qr-copy-text').onclick = async () => {
    try {
      const d = await API.get(`/api/weeks/by-date/${selWeek}`);
      const json = JSON.stringify(d);
      await navigator.clipboard.writeText(json);
      toast(copyText('transfer.copy_success', { size: (json.length / 1024).toFixed(1) }, `已复制整周数据（${(json.length / 1024).toFixed(1)} KB）`));
    } catch (e) { toast(e.message, 'err'); }
  };
  // 接收
  bd.querySelector('#qr-recv-start').onclick = () => startReceiver();
  bd.querySelector('#qr-recv-stop').onclick = () => { stopReceiver(); };
  bd.querySelector('#qr-import').onclick = () => doImport();
  window.addEventListener('resize', resizeQr);
}

async function startSender(weekId) {
  if (!weekId) { toast(copyText('transfer.week_required', {}, '请先选择周'), 'err'); return; }
  try {
    const d = await API.get(`/api/weeks/by-date/${weekId}`);
    stopSender();
    currentFrames = encodeFrames(JSON.stringify(d));
    frameIdx = 0;
    // 固定 QR 版本：按最长帧取最小可用版本（同版本→同模块数）
    const longest = currentFrames.reduce((a, b) => (a.length > b.length ? a : b), '');
    let version = 0;
    for (let v = 1; v <= 40; v++) {
      try { const t = window.qrcode(v, 'L'); t.addData(longest); t.make(); version = v; break; }
      catch { /* 容量不足，尝试更大版本 */ }
    }
    if (!version) { toast(copyText('transfer.encode_too_large', {}, '数据过大，无法编码为二维码'), 'err'); return; }
    const box = document.querySelector('#qr-canvas-box');
    box.innerHTML = `<img id="qr-frame-img" alt="${copyHTML('transfer.frame_alt', {}, '二维码帧')}">`;
    const img = box.querySelector('img');
    // 统一渲染到固定尺寸画布：任何版本/内容都输出完全相同的像素尺寸，传输框绝不动
    const RENDER_SIZE = 320;
    const renderFrame = (text) => {
      const canvas = document.createElement('canvas');
      canvas.width = RENDER_SIZE; canvas.height = RENDER_SIZE;
      const ctx = canvas.getContext('2d');
      const qr = window.qrcode(version, 'L');
      qr.addData(text); qr.make();
      const count = qr.getModuleCount();
      const quiet = 4; // 静区模块数
      const scale = RENDER_SIZE / (count + quiet * 2);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, RENDER_SIZE, RENDER_SIZE);
      ctx.fillStyle = '#000000';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) ctx.fillRect(quiet * scale + c * scale, quiet * scale + r * scale, scale + 0.5, scale + 0.5);
        }
      }
      return canvas.toDataURL('image/png');
    };
    // 按需渲染并缓存：大周数据不一次性同步渲染全部帧（避免卡顿与内存线性增长）
    const renderCache = new Map();
    const frameSrc = (i) => {
      if (!renderCache.has(i)) renderCache.set(i, renderFrame(currentFrames[i]));
      return renderCache.get(i);
    };
    const total = currentFrames.length;
    const play = () => {
      const fps = parseInt(document.querySelector('#qr-fps')?.value || '3', 10);
      img.src = frameSrc(frameIdx);
      const st = document.querySelector('#qr-send-status');
      if (st) st.textContent = copyText('transfer.send_status', {
        frame: frameIdx + 1, total, fps, count: d.entries?.length || 0, seconds: Math.ceil(total / fps)
      }, `帧 ${frameIdx + 1} / ${total} · ${fps} 帧/秒 · 数据 ${(d.entries?.length || 0)} 场会议 · 约 ${Math.ceil(total / fps)}s/轮`);
      frameIdx = (frameIdx + 1) % total;
    };
    senderTimer = setInterval(play, 1000 / parseInt(document.querySelector('#qr-fps')?.value || '3', 10));
    play();
    document.querySelector('#qr-send-start').disabled = true;
    document.querySelector('#qr-send-stop').disabled = false;
    // 播放中修改帧率 → 立即生效
    const fpsSel = document.querySelector('#qr-fps');
    if (fpsSel) {
      fpsSel.onchange = () => {
        if (!senderTimer) return;
        clearInterval(senderTimer);
        senderTimer = setInterval(play, 1000 / (parseInt(fpsSel.value, 10) || 3));
        play();
      };
    }
  } catch (e) { toast(e.message, 'err'); }
}
function stopSender() {
  if (senderTimer) { clearInterval(senderTimer); senderTimer = null; }
  const btn = document.querySelector('#qr-send-start'); if (btn) btn.disabled = false;
  const stop = document.querySelector('#qr-send-stop'); if (stop) stop.disabled = true;
}

function resizeQr() {
  const img = document.querySelector('#qr-frame-img');
  if (img) img.style.maxHeight = '300px';
}

/* ---------- 接收：摄像头扫码 ---------- */
async function startReceiver() {
  if (!navigator.mediaDevices?.getUserMedia) { toast(copyText('transfer.camera_unsupported', {}, '当前环境不支持摄像头（需 HTTPS 或本机访问）'), 'err'); return; }
  try {
    videoStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = document.querySelector('#qr-video');
    video.srcObject = videoStream;
    video.style.display = '';
    await video.play();
    recvChunks = new Map(); recvTotal = 0; recvCrc = '';
    document.querySelector('#qr-recv-start').disabled = true;
    document.querySelector('#qr-recv-stop').disabled = false;
    document.querySelector('#qr-recv-status').textContent = copyText('transfer.scanning_status', {}, '正在扫描…对准发送方屏幕上的二维码');
    const canvas = document.querySelector('#qr-scan');
    scanCtx = canvas.getContext('2d');
    receiverTimer = setInterval(scanFrame, 150);
  } catch (e) { toast(copyText('transfer.camera_open_failed', { message: e.message }, '无法打开摄像头：{message}'), 'err'); }
}
function scanFrame() {
  if (!videoStream || !scanCtx) return;
  const video = document.querySelector('#qr-video');
  if (video.readyState < 2) return;
  const canvas = document.querySelector('#qr-scan');
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  scanCtx.drawImage(video, 0, 0);
  const data = scanCtx.getImageData(0, 0, canvas.width, canvas.height);
  const code = window.jsQR(data.data, data.width, data.height);
  if (code && code.data) {
    const line = code.data.trim();
    if (line.startsWith(FRAME_PREFIX)) {
      const parts = line.split('|');
      if (parts.length === 5 && !recvChunks.has(parts[2])) {
        recvTotal = Math.max(recvTotal, parseInt(parts[1], 10) || 0);
        recvCrc = parts[3];
        recvChunks.set(parts[2], parts[4]);
        const st = document.querySelector('#qr-recv-status');
        st.textContent = copyText('transfer.recv_status', { got: recvChunks.size, total: recvTotal }, `已接收 ${recvChunks.size} / ${recvTotal} 帧`);
        if (recvChunks.size >= recvTotal) { st.textContent += copyText('transfer.recv_complete_suffix', {}, ' · 全部收齐，点击「解析并同步到服务器」'); }
      }
    }
  }
}
function stopReceiver() {
  if (receiverTimer) { clearInterval(receiverTimer); receiverTimer = null; }
  if (videoStream) { videoStream.getTracks().forEach(t => t.stop()); videoStream = null; }
  const video = document.querySelector('#qr-video'); if (video) video.style.display = 'none';
  const start = document.querySelector('#qr-recv-start'); if (start) start.disabled = false;
  const stop = document.querySelector('#qr-recv-stop'); if (stop) stop.disabled = true;
}

/* ---------- 接收：解析并导入服务器 ---------- */
async function doImport() {
  const text = document.querySelector('#qr-paste').value;
  const useScanned = recvChunks.size > 0;
  let payload = null;
  // 1) 摄像头扫到的帧
  if (useScanned) {
    const frames = [];
    for (let i = 0; i < recvTotal; i++) {
      if (!recvChunks.has(String(i))) { toast(copyText('transfer.frame_incomplete', { got: recvChunks.size, total: recvTotal }, `帧不完整：已收 ${recvChunks.size}/${recvTotal}`), 'err'); return; }
      frames.push(`${FRAME_PREFIX}${recvTotal}|${i}|${recvCrc}|${recvChunks.get(String(i))}`);
    }
    const r = decodeFrames(frames);
    if (!r.ok) { toast(copyText('transfer.scan_check_failed', {}, '扫码数据校验失败'), 'err'); return; }
    payload = r.payload;
  }
  // 2) 粘贴文本：完整 JSON 或逐行帧
  else if (text.trim()) {
    const trimmed = text.trim();
    if (trimmed.startsWith('{')) {
      try { payload = JSON.parse(trimmed); } catch { toast(copyText('transfer.invalid_json', {}, '粘贴的 JSON 无效'), 'err'); return; }
    } else {
      const r = decodeFrames(trimmed.split(/\r?\n/));
      if (!r.ok) { toast(r.crcError ? copyText('transfer.crc_failed', {}, '校验失败（数据损坏）') : copyText('transfer.frame_incomplete_short', {}, '帧不完整'), 'err'); return; }
      payload = r.payload;
    }
  } else { toast(copyText('transfer.data_required', {}, '请先扫码或粘贴数据'), 'err'); return; }

  if (!payload || !payload.id || !Array.isArray(payload.entries)) { toast(copyText('transfer.invalid_data', {}, '数据格式不正确'), 'err'); return; }
  const body = { id: payload.id, note: payload.note || '', prepared_by: payload.prepared_by || '',
                 entries: payload.entries, flex_entries: payload.flex_entries || [] };
  try {
    const res = await API.post('/api/weeks/import', body);
    const flexN = Array.isArray(res.flex_entries) ? res.flex_entries.length : 0;
    toast(copyText('transfer.sync_success', {
      week: res.id, count: res.entries?.length || 0, flex: flexN,
      flex_suffix: flexN ? copyText('transfer.sync_flex_suffix', { flex: flexN }, ` · 不定期 ${flexN} 场`) : ''
    }, `同步成功：周 ${res.id} · ${res.entries?.length || 0} 场会议${flexN ? ` · 不定期 ${flexN} 场` : ''} · 已设为当前周`));
    window.dispatchEvent(new Event('week-imported'));
  } catch (e) { toast(e.message, 'err'); }
}

function closeTransfer(bd) {
  stopSender(); stopReceiver();
  window.removeEventListener('resize', resizeQr);
}
