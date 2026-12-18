/**
 * RaptorQR 离线打包脚本
 *
 * 产物：
 *   1. RaptorQR_离线单文件版.html —— 完全自包含（双击即用，不依赖服务器/网络）
 *      改造点：
 *        a) 中和启动时的 preload fetch（file:// 下 fetch 会被浏览器拦截）
 *        b) 4 个 Web Worker 内联为 data: URL（Chromium 的 file:// 页面下 blob
 *           module worker 被拦截，data: module worker 可用；data: URL 有 2MB
 *           上限，故 Worker 脚本保持小体积、不内嵌 wasm）
 *        c) 所有 WASM 以 data: URI 形式由主线程注入 Worker（postMessage
 *           "wasm-assets" 消息，Worker 内 __RQR_WASM_URL(name) 取出地址；
 *           消息队列保证该消息先于应用协议消息处理）
 *        d) 主 bundle 中 new Worker(...) 替换为 __RQR_WORKER_FACTORY(...)
 *   2. RaptorQR_离线文件夹版/ —— 保留文件夹结构，仅中和 preload
 *      （供 Android APK 的 WebView 资源使用，也可用任意静态服务器托管）
 *
 * 所有替换点都经过断言校验，字符串不匹配会直接报错退出，避免静默生成坏文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ROOT, 'assets');

// ─── 读取源文件 ────────────────────────────────────────────────────────────────

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const manifest = fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8');
const iconSvg = fs.readFileSync(path.join(ROOT, 'raptorqr.svg'), 'utf8');

const MAIN_BUNDLE = fs.readFileSync(path.join(SRC, 'index-Bp_tA3Y_.js'), 'utf8');

const WORKER_FILES = [
  'decode.worker-CMAqArjK.js',
  'encode.worker-j6EDDCCU.js',
  'gif.worker-Bn7t6tBQ.js',
  'qr_render.worker-BTeIcqWC.js',
];

const WASM_FILES = [
  'raptorqr_fast_qr_wasm_bg-DEFhihBP.wasm',
  'raptorqr_raptorq_wasm_bg-C7Shp1E2.wasm',
  'zxing_reader-B47v7G7e.wasm',
  'zxing_writer-NQHybxPU.wasm',
];

const workers = Object.fromEntries(WORKER_FILES.map((f) => [f, fs.readFileSync(path.join(SRC, f), 'utf8')]));
const wasmBytes = Object.fromEntries(WASM_FILES.map((f) => [f, fs.readFileSync(path.join(SRC, f))]));

const b64 = (buf) => Buffer.from(buf).toString('base64');

function assertOccurrences(haystack, needle, expected, label) {
  let n = 0;
  let i = -1;
  while ((i = haystack.indexOf(needle, i + 1)) >= 0) n++;
  if (n !== expected) {
    throw new Error(`断言失败: ${label} 期望出现 ${expected} 次，实际 ${n} 次`);
  }
  console.log(`  ✓ ${label}: ${n} 次`);
}

// ─── 1. 中和主 bundle 的 preload fetch ────────────────────────────────────────
// 源码 preload.ts 中 cacheRuntimeAsset 用 fetch 拉取所有资源，file:// 下必失败。
// 将 preload 循环里的 await ua(a) 替换为 await 0 —— 进度照常走完，但不发请求。

const PRELOAD_CALL = 'await ua(a)';
assertOccurrences(MAIN_BUNDLE, PRELOAD_CALL, 1, 'preload 调用点 (await ua(a))');
let mainPatched = MAIN_BUNDLE.replace(PRELOAD_CALL, 'await 0');

// ─── 2. 文件夹版：只中和 preload，其余原样 ────────────────────────────────────

const folderOut = path.join(ROOT, 'RaptorQR_离线文件夹版');
fs.rmSync(folderOut, { recursive: true, force: true });
fs.mkdirSync(folderOut, { recursive: true });
fs.mkdirSync(path.join(folderOut, 'assets'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(folderOut, 'index.html'));
fs.copyFileSync(path.join(ROOT, 'sw.js'), path.join(folderOut, 'sw.js'));
fs.copyFileSync(path.join(ROOT, 'manifest.webmanifest'), path.join(folderOut, 'manifest.webmanifest'));
fs.copyFileSync(path.join(ROOT, 'raptorqr.svg'), path.join(folderOut, 'raptorqr.svg'));
fs.writeFileSync(path.join(folderOut, 'assets', 'index-Bp_tA3Y_.js'), mainPatched);
for (const f of [...WORKER_FILES, ...WASM_FILES]) {
  fs.copyFileSync(path.join(SRC, f), path.join(folderOut, 'assets', f));
}
console.log('文件夹版已生成 →', folderOut);

// ─── 3. 单文件版 ──────────────────────────────────────────────────────────────

const wasmDataUri = Object.fromEntries(
  WASM_FILES.map((f) => [f, `data:application/wasm;base64,${b64(wasmBytes[f])}`]),
);

// 3.1 主 bundle：Worker 创建 new Worker( → __RQR_WORKER_FACTORY(
assertOccurrences(mainPatched, 'new Worker(', 4, '主 bundle 中 new Worker( 调用');
mainPatched = mainPatched.split('new Worker(').join('__RQR_WORKER_FACTORY(');

// 3.2 主 bundle：Worker 文件名 → 全局 data URL 变量引用
// 每个文件名出现 2 次：① preload 的 URL 常量定义（中和 preload 后为死代码，替换无害）
// ② Worker 创建处的字面量（替换后 new URL(dataUrl, base) 仍为绝对 URL）
const workerGlobals = {
  'decode.worker-CMAqArjK.js': '__RQR_WORKERS.decode',
  'encode.worker-j6EDDCCU.js': '__RQR_WORKERS.encode',
  'gif.worker-Bn7t6tBQ.js': '__RQR_WORKERS.gif',
  'qr_render.worker-BTeIcqWC.js': '__RQR_WORKERS.qr_render',
};
for (const [file, global] of Object.entries(workerGlobals)) {
  assertOccurrences(mainPatched, `new URL("${file}",import.meta.url)`, 2, `主 bundle 中 ${file}`);
  mainPatched = mainPatched.split(`new URL("${file}",import.meta.url)`).join(`new URL(${global},import.meta.url)`);
}

// 3.3 各 Worker：前置 bootstrap（注册 wasm 资源注入监听）+
//     wasm 文件名 → __RQR_WASM_URL("文件名")（从注入的 map 取 data URI 地址）
const WORKER_BOOTSTRAP = `self.__RQR_WASM_MAP = null;
self.__RQR_DEBUG = false;
// 顶层 await：挂起模块求值直到 wasm 资源注入到达（已验证：await 期间消息照常派发）。
// 这样模块级的急切 init（zxing 顶层 await、ensureFastQrWasm）必然在 map 到达后执行。
await new Promise(function (__rqr_resolve) {
  self.addEventListener("message", function __rqr_wasm_boot(e) {
    if (self.__RQR_DEBUG) { self.__RQR_MSG_COUNT = (self.__RQR_MSG_COUNT || 0) + 1; if (self.__RQR_MSG_COUNT <= 5) self.postMessage({type:"wasm-msg-log", n: self.__RQR_MSG_COUNT, t: e.data && e.data.type}); }
    if (e.data && e.data.type === "wasm-assets") { self.__RQR_WASM_MAP = e.data.map; self.__RQR_DEBUG = !!e.data.debug; if (self.__RQR_DEBUG) self.postMessage({type:"wasm-map-received", keys: Object.keys(e.data.map||{}), n: (e.data.map?Object.keys(e.data.map).length:0)}); __rqr_resolve(true); }
  });
});
self.__RQR_WASM_URL = function (name) {
  if (self.__RQR_WASM_MAP && self.__RQR_WASM_MAP[name]) return self.__RQR_WASM_MAP[name];
  if (self.__RQR_DEBUG) self.postMessage({type:"wasm-url-called", name: name, hasMap: !!self.__RQR_WASM_MAP, keys: self.__RQR_WASM_MAP?Object.keys(self.__RQR_WASM_MAP):[]});
  throw new Error("RaptorQR WASM 资源未注入: " + name);
};
`;

const patchedWorkers = {};
for (const file of WORKER_FILES) {
  let code = workers[file];
  for (const wasmFile of WASM_FILES) {
    const needle = `new URL("${wasmFile}",import.meta.url)`;
    const n = code.split(needle).length - 1;
    if (n > 0) {
      if (n !== 1) throw new Error(`断言失败: ${file} 中 ${wasmFile} 期望 1 次，实际 ${n} 次`);
      code = code.replace(needle, `new URL(__RQR_WASM_URL("${wasmFile}"),import.meta.url)`);
    }
  }
  patchedWorkers[file] = WORKER_BOOTSTRAP + code;
}

// 3.4 组装单文件 HTML
const workerDataUrls = WORKER_FILES.map((f) => {
  const g = workerGlobals[f].replace('__RQR_WORKERS.', '');
  const dataUrl = `data:text/javascript;base64,${b64(patchedWorkers[f])}`;
  if (dataUrl.length > 1_800_000) {
    throw new Error(`${f} 的 data URL 过大 (${dataUrl.length})，可能触发 Chromium 2MB 限制`);
  }
  console.log(`  ✓ ${f} data URL: ${(dataUrl.length / 1024).toFixed(0)} KB`);
  return `  window.__RQR_WORKERS.${g} = "${dataUrl}";`;
}).join('\n');

const wasmMapLines = WASM_FILES.map((f) => `    ${JSON.stringify(f)}: "${wasmDataUri[f]}"`).join(',\n');

const prelude = `<script>
(function () {
  window.__RQR_WORKERS = {};
${workerDataUrls}

  var WASM_MAP = {
${wasmMapLines}
  };

  window.__RQR_WORKER_FACTORY = function (url, opts) {
    if (window.__RQR_DEBUG_MODE) console.error("[FACTORY] called: " + String(url).slice(0, 60));
    var w = new Worker(url, opts);
    try {
      w.postMessage({ type: "wasm-assets", map: WASM_MAP, debug: window.__RQR_DEBUG_MODE === true });
      if (window.__RQR_DEBUG_MODE) console.error("[FACTORY] posted wasm-assets");
    } catch (e) {
      console.error("WASM 资源注入失败:", e && e.name, e && e.message);
    }
    return w;
  };
})();
<\/script>`;

const inlineModule = `<script type="module">
${mainPatched.replace(/<\/script/g, '<\\/script')}
<\/script>`;

// 原 index.html 的头尾改造：manifest / icon 内联为 data: URI
const head = indexHtml
  .replace(
    '<link rel="manifest" href="./manifest.webmanifest" />',
    `<link rel="manifest" href="data:application/manifest+json;base64,${b64(manifest)}" />`,
  )
  .replace(
    '<link rel="icon" href="./raptorqr.svg" type="image/svg+xml" />',
    `<link rel="icon" href="data:image/svg+xml;base64,${b64(iconSvg)}" type="image/svg+xml" />`,
  )
  .replace(
    '<script type="module" crossorigin src="./assets/index-Bp_tA3Y_.js"></script>',
    '',
  );

const singleOut = `${head}${prelude}${inlineModule}</body></html>`;

// 3.5 语法校验（Node 的 V8 解析模块代码，含 import.meta 语法）
const tmp = path.join(ROOT, '.tmp_check.mjs');
fs.writeFileSync(tmp, mainPatched);
try {
  execSync(`node --check "${tmp}"`, { stdio: 'pipe' });
  console.log('  ✓ 主 bundle 语法校验通过 (node --check)');
} finally {
  fs.rmSync(tmp, { force: true });
}

// Worker bootstrap + 改造后代码也做语法校验
for (const [file, code] of Object.entries(patchedWorkers)) {
  const tmpW = path.join(ROOT, `.tmp_check_worker.mjs`);
  fs.writeFileSync(tmpW, code);
  try {
    execSync(`node --check "${tmpW}"`, { stdio: 'pipe' });
    console.log(`  ✓ ${file} 语法校验通过`);
  } finally {
    fs.rmSync(tmpW, { force: true });
  }
}

fs.writeFileSync(path.join(ROOT, 'RaptorQR_离线单文件版.html'), singleOut, 'utf8');
console.log('单文件版已生成 → RaptorQR_离线单文件版.html');
console.log('  文件大小:', (fs.statSync(path.join(ROOT, 'RaptorQR_离线单文件版.html')).size / 1024 / 1024).toFixed(2), 'MB');
