# Changelog

All notable changes to Memory Core are recorded here. The release workflow reads the section whose version matches the pushed `v*` tag and uses it as the GitHub Release body.

## [Unreleased]

### Added

- Nothing yet.

## [0.3.11] - 2026-12-23

### Added

- Dynamic person cues: queries now load canonical names and aliases from the current workspace/visibility, so people stored outside `knownPersons` still trigger precise person filtering.
- Retention tiers: `active → cold → archived`, with cold details stored separately and deep queries including old memories; `archiveAfterDays=0` means unlimited.
- Settings page maintenance: backup list, export, import into a new DB, one-click switch/restart, and manual vector rebuild.
- Desktop packaging: self-contained Linux/Windows/macOS bundles and a GitHub Actions matrix.

### Changed

- Plugin detail description now covers capture, injection, tools, settings cards, data boundaries, offline behavior, and limitations.
- Removed references to unimplemented platform entry points.
- Node requirement aligned with DSH 0.3.0-rc.1: `^24.22.3 || ^26.13.1`; the current build uses Node 24.24.0.
- GitHub Actions upgraded to Node 24 runtimes: checkout v7, setup-node v7, cache v6, upload-artifact v7, download-artifact v8, action-gh-release v3.

### Fixed

- Three desktop artifacts no longer upload duplicate `SHA256SUMS` asset names to a release.
- macOS packaging is cross-built on Ubuntu because the `macos-14` runner was retired.

## [0.3.10] - 2026-12-23

### Changed

- Expanded the plugin detail description into a complete feature, usage, and boundary guide.
- Added localized Chinese/English detail descriptions while keeping the single-image detail document required by DSH.

## [0.3.9] - 2026-12-22

### Added

- First public release: local memory service with SQLite/FTS5, Qwen3 ONNX vectors, hybrid FTS + vector retrieval, citations, and workspace/visibility isolation.
- DSH bridge with turn capture, first-step memory injection, `memory_search`/`memory_health`, settings page, status panel, schedule controls, and retention controls.
- Full export/backup, JSONL import, safe DB switch, retention tiers, and vector rebuild tooling.
- Linux, Windows, and macOS self-contained desktop packages.
- GitHub Actions build workflow with manual artifacts and tag-driven releases.

[Unreleased]: https://github.com/stacktime/memory-core/compare/v0.3.11...HEAD
[0.3.11]: https://github.com/stacktime/memory-core/compare/v0.3.9...v0.3.11
[0.3.10]: https://github.com/stacktime/memory-core/compare/v0.3.9...v0.3.11
[0.3.9]: https://github.com/stacktime/memory-core/releases/tag/v0.3.9
