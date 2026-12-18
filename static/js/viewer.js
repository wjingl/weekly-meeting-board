/* 全屏 PDF 查看器（图片查看器式）：黑底全屏 + iframe 内嵌 PDF。
   纸质汇表为 A4 横向 → 用 CSS transform 把 PDF 自身旋转为横向展示、填满屏幕：
   竖屏旋转 90°、物理横屏旋转 0°，不依赖屏幕方向锁/陀螺仪，用户无论横竖都看到横表；
   物理旋转手机时自动调整，不会翻转到错误方向。 */
let orientBound = false;

function applyPdfOrientation() {
  const stage = document.querySelector('.pdf-stage');
  const f = document.getElementById('pdf-frame');
  if (!stage || !f) return;
  const sw = stage.clientWidth, sh = stage.clientHeight;
  if (sw < sh) {
    // 竖屏：旋转 90°，用舞台的“高”作 iframe 宽、“宽”作高 → 横向填满
    f.style.width = sh + 'px';
    f.style.height = sw + 'px';
    f.style.transform = 'translate(-50%, -50%) rotate(90deg)';
  } else {
    // 物理横屏：不旋转，直接填满
    f.style.width = sw + 'px';
    f.style.height = sh + 'px';
    f.style.transform = 'translate(-50%, -50%) rotate(0deg)';
  }
}

export function openPdfViewer(url, title = '纸质汇表') {
  const overlay = document.getElementById('pdf-viewer');
  if (!overlay) return;
  const frame = document.getElementById('pdf-frame');
  // inline=1：让导出接口以 inline 方式返回，否则 iframe 内会被浏览器当作下载；
  // 追加 #zoom=page-width 让 PDF 初始按页宽适应（多数内置查看器支持）
  const base = String(url).split('#')[0];
  frame.src = `${base}${base.includes('?') ? '&' : '?'}inline=1#zoom=page-width`;
  const t = document.getElementById('pdf-title');
  if (t) t.textContent = title;
  overlay.hidden = false;
  document.body.style.overflow = 'hidden';   // 锁定背景滚动
  requestAnimationFrame(applyPdfOrientation);
  if (!orientBound) {
    window.addEventListener('orientationchange', () => requestAnimationFrame(applyPdfOrientation));
    window.addEventListener('resize', () => requestAnimationFrame(applyPdfOrientation));
    orientBound = true;
  }
  // 尽力全屏（隐藏浏览器地址栏）；不支持时静默
  if (overlay.requestFullscreen) overlay.requestFullscreen().catch(() => {});
}

export function closePdfViewer() {
  const overlay = document.getElementById('pdf-viewer');
  if (!overlay || overlay.hidden) return;
  document.getElementById('pdf-frame').src = 'about:blank';  // 停止加载
  overlay.hidden = true;
  document.body.style.overflow = '';
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
