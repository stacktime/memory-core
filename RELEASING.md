# Releasing

1. Update the bundle version in `adapters/dsh/plugin/package.json` and any version references in the READMEs.
2. Add the matching section to `CHANGELOG.md`, for example `## [0.3.12] - 2026-12-24`.
3. Commit and push `main`.
4. Push an annotated `vX.Y.Z` tag.

The tag triggers `.github/workflows/build.yml`:

- builds the plugin tgz and Linux/Windows/macOS desktop packages;
- runs `packaging/release-notes.mjs`, which extracts the tag's `CHANGELOG.md` section into `release-notes.md`;
- publishes those files to the GitHub Release.

If the changelog section is missing, the release job fails instead of publishing an empty body. The existing `v0.3.9` and `v0.3.11` release bodies were backfilled from the same changelog.
