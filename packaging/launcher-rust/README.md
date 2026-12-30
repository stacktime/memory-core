# Memory Core Launcher Rust PoC

Tauri 2 + Rust 的启动器验证版，**不替换现有 Electron 启动器**。

## 验证范围

- Tauri WebView2 窗口；
- Rust 诊断 Node/DSH/core/服务/模型状态；
- Windows 系统代理检测；
- 用 Reqwest + 系统代理解析测试 GitHub 下载；
- `--no-bundle` 单 exe，Windows runner 构建。

暂不包含：Node 下载、core 安装/卸载、插件安装、自启动、模型下载。跑通后再迁移。

## 构建

```sh
cd packaging/launcher-rust
npm install
npm run build
```

Windows 产物：`src-tauri/target/release/memory-core-launcher-rust.exe`。

## 注意

- Tauri 依赖系统 WebView2；Win10/11 一般自带。
- Rust 的 `reqwest` 不会自动使用 Windows 系统代理；PoC 用 PowerShell 的 `GetSystemWebProxy().GetProxy(url)` 解析，再给 reqwest 设置代理。正式迁移时应改为 WinHTTP/WinINet API。
- 未签名，SmartScreen 可能提示。
