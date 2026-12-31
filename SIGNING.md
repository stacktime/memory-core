# Windows 代码签名

Rust 启动器的 Windows 产物支持 Authenticode 签名。**签名必须使用你自己的代码签名证书**；仓库不会包含证书或私钥。

## 证书选择

| 方式 | 适用 | 说明 |
|---|---|---|
| OV/EV 代码签名证书（.pfx） | 个人/公司 | DigiCert、Sectigo、SSL.com 等；EV 可更快建立 SmartScreen 信誉 |
| Azure Trusted Signing | 有 Azure/企业身份 | 在 Azure 创建 Trusted Signing 账户并通过身份验证 |
| SignPath.io | 开源项目 | 可申请开源签名；需要项目审核 |

普通自签名证书只能用于内部测试，Windows 仍会提示“未知发布者”，不能解决 SmartScreen。

## GitHub Actions 配置

在仓库 **Settings → Secrets and variables → Actions** 添加：

- `WINDOWS_CERT_PFX_BASE64`：`.pfx` 文件的 Base64 文本；
- `WINDOWS_CERT_PASSWORD`：`.pfx` 密码。

生成 Base64（PowerShell）：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\codesign.pfx"))
```

配置后，`launcher-rust` job 会自动：

1. 导入证书到当前用户证书库；
2. 用 `signtool` 做 SHA-256 签名；
3. 使用 DigiCert 时间戳；
4. `Get-AuthenticodeSignature` 验签，失败则构建失败；
5. 删除临时 `.pfx`；
6. 对**已签名**的 exe 生成 SHA256。

没有配置 secrets 时，工作流会跳过签名，产物保持未签名。

## 本地签名

```powershell
.\packaging\launcher-rust\sign-windows.ps1 `
  -PfxPath "C:\path\codesign.pfx" `
  -Password "pfx-password" `
  -ExePath ".\dist\launcher-rust\memory-core-launcher-rust-windows-x64.exe"
```

脚本会调用 Windows SDK 的 `signtool.exe`，签名并验签。

## 注意

- `.pfx` 和密码不要提交到仓库、不要贴到 Issue/聊天；
- 证书过期后需要更新 secrets 并重新发布；
- 签名后必须重新生成 SHA256，不能沿用未签名文件的旧哈希；
- Electron 回退版仍可单独用 electron-builder 的 `CSC_LINK` / `CSC_KEY_PASSWORD` 签名。
