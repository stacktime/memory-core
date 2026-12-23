# 发布流程

1. 更新 `adapters/dsh/plugin/package.json` 里的插件版本，并同步 README 中的版本引用。
2. 在 `CHANGELOG.md` 增加对应版本的中文段落，例如 `## [0.3.12] - 2026-12-24`。
3. 提交并推送 `main`。
4. 在最新 `main` 上打 annotated `vX.Y.Z` tag。

tag 会触发 `.github/workflows/build.yml`：

- 构建插件 tgz 和 Linux/Windows/macOS 桌面包；
- 运行 `packaging/release-notes.mjs`，按 tag 从 `CHANGELOG.md` 提取中文段落，写入 `release-notes.md`；
- 把构建产物和中文 Release 正文发布到 GitHub Release。

如果对应版本的 CHANGELOG 段落不存在或为空，Release job 会直接失败，不会发布空正文。`v0.3.9` 和 `v0.3.11` 的 Release 正文也已按同一份中文 CHANGELOG 回填。

**注意：** changelog 和 release notes 统一用中文；代码、API、文件名和必要的技术名词保留英文。