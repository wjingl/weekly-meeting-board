# RaptorQR-App — 收发一体 Android APK

将 RaptorQR（QR 码动画文件传输）打包为 Android 应用。**发送（屏幕播放 QR 动画）
与接收（摄像头扫码）两个功能都在一个 App 内，完全离线工作**。

## 已构建产物

- 项目根目录：`RaptorQR-v1.0.0.apk`（release 签名，直接安装）
- 包名：`com.raptorqr.app`，minSdk 26（Android 8.0+），targetSdk 35
- 本目录构建产物：`app/build/outputs/apk/release/app-release.apk`

## 使用

1. 安装 `RaptorQR-v1.0.0.apk`（允许"安装未知来源应用"）。
2. 打开 App 即进入 **发送端**：选择文件 → Start Live QR → 屏幕播放 QR 动画。
3. 另一台设备（另一部手机、或 PC 上的 `RaptorQR_离线单文件版.html`）切换到
   **📥 Receiver**，用摄像头对准播放动画的屏幕，即可还原并保存文件。
4. 首次使用接收端时授予摄像头权限。

## 技术实现

- **WebView + WebViewAssetLoader**：将打进 APK 的 Web 资源
  （`app/src/main/assets/www/`）以 `https://appassets.androidplatform.net` 安全源
  加载。相比 file:// 直接加载：
  - 安全上下文 → 摄像头 `getUserMedia` 可用（接收端扫码）
  - 同源 https → fetch / Web Worker / WASM 全部可用
- **文件选择**：`onShowFileChooser` → SAF 系统文件选择器（发送端选文件）
- **摄像头权限**：`onPermissionRequest` 授权 + 运行时权限请求
- Web 资源来自根目录 `RaptorQR_离线文件夹版/`（已中和启动 preload，
  见 `build_offline.mjs` 说明），与离线 HTML 单文件版同一套改造。

## 重新构建

需要：JDK 17+、Android SDK（platform 35 + build-tools 35）。

```bash
# 1. 更新 Web 资源（可选）：
node ../build_offline.mjs
# 2. 同步资源到 APK：
rm -rf app/src/main/assets/www && cp -r ../RaptorQR_离线文件夹版 app/src/main/assets/www
# 3. 构建（本仓库已带 gradle wrapper）：
export JAVA_HOME=<JDK 17+ 路径>
export ANDROID_HOME=<Android SDK 路径>
./gradlew assembleRelease
```

产物：`app/build/outputs/apk/release/app-release.apk`

签名密钥：`app/release.keystore`（alias `raptorqr`，口令见 `app/build.gradle`，
仅为本地分发用途）。

## 已知说明

- 首次启动时应用内可能打印 "Service worker registration failed"——
  在 `appassets.androidplatform.net` 域上不影响功能，属预期日志。
- 已连接的真机（嵌入式精简设备）因缺少标准 Android 工具链，
  未能完成 UI 冒烟验证；APK 的签名与资源完整性已验证。
