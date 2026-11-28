# Quire EPUB Reader

A local-first, offline EPUB reader. Android is the active target; iOS is planned and untested. The working identity is in `src/config/identity.json`.

The current handoff is `codex/customization-handoff` in [omerbakalovic/quire](https://github.com/omerbakalovic/quire), combining Claude's customization work through C6b at `100842c` with the recovered Android build fixes and matrix coverage. **Start with [PROGRESS.md](PROGRESS.md)** for current status and [the customization roadmap](docs/customization-roadmap.md) for the remaining milestones.

## Using the app

Open **Quire**, tap **Add books**, or open/share an EPUB from another app. Tap a library entry to read. The centre tap reveals controls; Aa opens the unified Reading Look editor with profiles, a font-size slider and live sample-page preview. Settings → Reading look includes profiles, layouts, gestures and page-turn options.

| App | Package | Operation |
| --- | --- | --- |
| Quire | `app.quire.reader` | Release APK with bundled code; no Metro/cable after install |
| Quire Dev | `app.quire.reader.dev` | Debug APK plus Metro; separate library for testing |

Release APKs use the template debug key for sideloading, not store distribution. Successful [Android APK workflow runs](https://github.com/omerbakalovic/quire/actions/workflows/android-apk.yml) provide a `Quire-apk` artifact. On 2026-11-26 Omer confirmed that the host updater successfully updated both phone apps after the Skia build fix in `a9b9ae0`. Functional device regression testing remains pending. That confirmation predates the current C6b handoff; its combined APKs still require a host build and phone installation. Check artifact revisions before installing.

## Development

Use Node 22 compatible with the lockfile, JDK 17, and an Android SDK for native builds. Install with `npm ci`. A short Windows checkout path helps native builds. See [Android validation](docs/android-validation.md).

| Command | Purpose |
| --- | --- |
| `npm test` | Domain, bridge/debug, reader DOM, settings and shader tests |
| `npx tsc --noEmit` | Type check |
| `npm run reader` | Bundle reader and checked foliate patch |
| `npm run fixtures` | Rebuild synthetic EPUB fixtures |
| `npm run books` | Download hash-pinned test books (gitignored) |
| `npm run android` | Build/install Quire Dev and start Metro |
| `npm run apk` | Build standalone arm64 release into `dist/` |
| `npm run apk -- --install --serial SERIAL` | Build and install on selected device |
| `npm run phone-matrix -- --quick` | Quick emulator checks by default |
| `npm run phone-doctor` | Diagnose ADB/app/Metro readiness |

The matrix targets USB with `--phone` or a selected device with `--serial`. `--fresh` clears test data; ordinary reinstalls preserve it. Native dependency changes require an APK rebuild. On Xiaomi/HyperOS an install can require confirmation on the phone.

## Code map

| Location | Responsibility |
| --- | --- |
| `src/app/`, `src/reader/` | Screens, reader controls, themes, turn overlay |
| `src/library/store.ts`, `src/domain/` | JSON persistence and domain rules; SQLite pending |
| `src/look/` | Live preview, profiles and editor controls |
| `src/settings/` | Layered settings, profiles, fonts, layouts and CSS |
| `src/renderer/` | Typed host/WebView bridge and native module boundary |
| `src/reader-page/` | EPUB rendering, notes, gestures and position |
| `src/turns/` | Fade/Slide shader packs |
| `modules/quire-loopback/` | Android HTTP ranges, import and persistence |
| `vendor/foliate-js/`, `patches/foliate/` | Pinned engine and bundle-time patch |
| `plugins/`, `scripts/` | Native setup, builds and test harness |

[DECISIONS.md](DECISIONS.md) records architecture. [Customization](docs/customization.md) is partly implemented design. [EPUB_READER_PROMPT.md](EPUB_READER_PROMPT.md) remains the broader specification.
