# Memory Core Launcher Rust PoC

Tauri 2 + Rust 的启动器迁移版，**暂不替换现有 Electron 启动器**。

## 验证范围

- Tauri WebView2 窗口；
- Rust 诊断 Node/DSH/core/服务/模型状态；
- Windows 系统代理检测；
- Node 下载、GitHub core/插件下载、npm 安装；
- 配置端口/DB/token、启动/停止、自启动、卸载；
- 独立模型下载；
- `--no-bundle` 单 exe，Windows runner 构建。

仍不包含：手动选择 dsh 文件、正式 WinHTTP 代理实现、签名/安装包。

## 构建

```sh
cd packaging/launcher-rust
npm install
npm run build
```

Windows 产物：`src-tauri/target/release/memory-core-launcher-rust.exe`。

Release 资产名：`memory-core-launcher-rust-windows-x64.exe`（约 11MB，需系统 WebView2）。

## 注意

- Tauri 依赖系统 WebView2；Win10/11 一般自带。
- Rust 的 `reqwest` 不会自动使用 Windows 系统代理；PoC 用 PowerShell 的 `GetSystemWebProxy().GetProxy(url)` 解析，再给 reqwest 设置代理。正式迁移时应改为 WinHTTP/WinINet API。
- 未签名，SmartScreen 可能提示。
