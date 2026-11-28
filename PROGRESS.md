# Progress

Updated 2026-11-28. Earlier milestone notes and measurements are preserved in [the historical log](docs/history/progress-through-2026-11-25.md).

## Current checkpoint: 2026-11-28

Recovered through Claude's `100842c` (C6b), which is already on the fork. Combined with the local Android SDK/CMake updater fixes, portable preview test, and PR #10 text-size matrix. The full recovery history remains on local `codex/resume-android`; publication of the combined source uses `codex/customization-handoff` through the GitHub connector. The November 26 publication attempt did not complete; its earlier claim below is corrected by this entry.

| Area | Current status |
| --- | --- |
| C1/C2 editor and live preview | Implemented; later emulator runs 20-22 completed the follow-up checks that were previously interrupted |
| C3 app-wide themes | Implemented, merged PR #16; recorded emulator runs 24-25 |
| C4 custom themes and color picker | Implemented, merged PR #17; recorded runs 27-32 |
| C5 bars editor and C5b drag reorder | Implemented, merged PRs #18/#19; recorded runs 33-38 |
| C6 library layout and preview | Implemented, merged PR #21; recorded runs 40-41 |
| C6b library colors and fonts | Implemented at `100842c`: shared pill color, custom shelf background, title font family, full picker for an individual book; final device validation pending |
| C7 reading bookmark | Planned, not implemented |
| C8 current-book preview | Optional later work |

Current recovery checks: `npm test` reports 235 tests, 231 passed, 4 skipped (optional downloaded books absent), 0 failures. TypeScript, reader bundling, matrix syntax and diff checks pass. These are host checks, not a new APK/device result. Run 42 contains partial screenshots without a completed summary.

The roadmap contains the detailed historical checks. The quick matrices still report the two known noteref-turn failures; these are not a green full regression result. C6 notes also record navigation errors after emulator screen-size/density changes, reproduced on its base branch.

Next: validate C6b on device, including per-book color precedence, library/preview parity, title fonts, profile/global scope and restart persistence. Confirm the intended Shared with reading labels before closing C6b. Then proceed to C7 planning/implementation. Preserve user libraries and native v1 backups. Latest combined APK installation is not confirmed; the earlier successful phone update predates these changes.

## Historical November 26 recovery

### Earlier handoff: customization C1/C2, 2026-11-26 evening

Recovered Claude's committed `f784f76` from `C:\dev\quire`, already present on GitHub. Every tracked file in that checkout matches its commit. Integrated it with the earlier CMake/SDK updater fixes and PR #10 matrix coverage; resolved overlaps without dropping either text-size or Reading Look checks. The full local merge is preserved on `codex/resume-android`; the combined source is published as a checkpoint on `codex/customization-handoff` based on Claude's commit (normal Git transport is blocked in this agent, so publishing uses the GitHub connector).

- **C1 implemented:** unified `/look` editor from Aa and Settings, profiles and size/theme controls, per-book/global/profile scope, Revert, profile management, library format 2 and a one-time native v1 backup.
- **C2 implemented:** sample EPUB rendered by the real reader, live typography/theme/light preview, sample header/footer, responsive preview size. Latest fixes allow vertical scrolling over sliders, scroll the top controls on short screens, and fold the preview while typing.
- **C3-C7 planned:** app-wide themes, custom colors, visual bars editing/reordering, extended library appearance, and persistent reading bookmarks. C8 current-book preview is optional later work. See [the roadmap](docs/customization-roadmap.md).
- **Recovered validation:** C1 phone run 16: 36/36; C2 emulator runs 18 and 19: 8/8 Reading Look checks. Run 19 found slider/keyboard/landscape usability problems; `f784f76` addresses them. Run 20 was interrupted at the usage limit; `run20m` has screenshots/XML but no completed summary. Do not treat the fixes as device-verified.
- **Current phone status:** the earlier build was installed successfully, as confirmed by Omer. The newly combined C1/C2 APKs still need building/installing through `scripts/update-phone.ps1`; this agent cannot start ADB. No new phone update is claimed here.
- **Recovery checks:** 187 tests: 183 passed, 4 skipped (optional downloaded books absent), 0 failed; TypeScript and reader bundle passed. The sample-content test uses the pinned ZIP reader, removing its host unzip dependency.
- **Handoff discipline:** percentages cannot be monitored in this session. Save small, testable checkpoints; do not rely on an automatic 90% stop. No feature expansion was started during recovery.

Next: run the host updater for both apps, then verify vertical swipes over sliders, horizontal slider changes, keyboard/preview restoration, landscape scrolling, and return to the original book position. Preserve both libraries; never use `--fresh` for this handoff. Finish C2 acceptance before starting C3.

## Earlier recovery history

2026-11-26 installation confirmed: Omer reports that the host updater successfully updated Quire and Quire Dev after the scoped Skia fix in `a9b9ae0`. Build and phone installation are complete by user confirmation; functional regression testing and offline launch verification remain pending. The resumed code and documentation are committed locally on `codex/resume-android` and have not been pushed to GitHub.

2026-11-26 earlier build troubleshooting: the host updater reached native compilation, then failed on `:shopify_react-native-skia:configureCMakeDebug[arm64-v8a]` after 577 tasks. The policy plugin had selected the wrong module name. It now supports Expo's scoped name and the legacy name, including upgrades of existing generated blocks. Plugin regression tests (3), Expo prebuild and a generated-Groovy selector check pass; the actual failed CMake configuration now completes with the policy argument. A full Gradle retry in the agent was blocked by host cache permissions. Both APKs and installation were pending at that point; the later successful host update is recorded above. The updater now saves `update-phone.log` for subsequent diagnosis.

2026-11-26 update: Omer authorized updating both apps on the connected phone. The SDK was found under `%USERPROFILE%\AppData\Local\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\Android\Sdk`, not the unredirected path in Claude's local.properties. The host updater now discovers that location, and its resolver was verified against the installed SDK. The agent still cannot start either ADB binary, so no installation occurred through the agent. Run `scripts/update-phone.ps1` from host PowerShell; see [Android validation](docs/android-validation.md). Phone work is authorized again; earlier deferral notes describe the previous session.

## Recovered checkpoint

The active integration branch is `m1b-import-reading` in [omerbakalovic/quire](https://github.com/omerbakalovic/quire). Despite its name, it includes navigation, footnotes and substantial Milestone 4 customization. The recovered integration commit is `4256b70`. The Desktop checkout was still at M1a (`5417a65`); Claude was building from `C:\dev\quire`. This checkout resumes on `codex/resume-android` from the integration commit.

| PR | State at handoff | Work |
| --- | --- | --- |
| #1–#3 | Merged | Footnotes, navigation/position, standalone app and library |
| #4–#7 | Merged | Customization design, settings, themes, fonts, layout and controls |
| #8 | Merged as `355447f` | Gestures, battery, session reading estimates, px/pt font scaling |
| #9 | Merged as `4256b70` | Skia Fade/Slide page-turn spike |
| #10 | Open, head `91cbb33` | Automated text-size/position checks and importing missing fixtures |

The interruption was **building and validating the merged apps**, not an unresolved #8/#9 merge conflict. The debug build failed; there is no successful subsequent release build in the recovered logs. The November 23 APK is not the November 25 merged build.

## Implemented

- Android EPUB import through picker, Open with and Share; hash deduplication; local library, covers, Minimal/Pills appearance and edition labels. Storage is a JSON index, not SQLite.
- Native loopback with range reads into pinned foliate-js; chapter CSP and DRM checks; pagination and chapter-local scrolling. A checked bundle-time patch removes the paginator's 100 ms delay without editing vendored source.
- Nested contents, chapter navigation, progress slider, CFI with section/fraction restore fallbacks, jump back stack and external-link confirmation.
- Quire's note sheet, cross-file notes, empty-anchor extraction, chained notes, previous/next, copy and back to text. The app does not use foliate's detached footnote views.
- Settings registry and layers, Reading look, profiles, Aa, seven themes, brightness/dimmer/warmth, bundled OFL fonts and custom font import.
- Header/footer slots, Bare/Classic/Informative presets, configurable control rows and gestures; battery and session time-left estimates.
- Absolute px/pt font scaling has a code fix; complete device regression testing is pending.
- Fade/Slide snapshot overlays, off by default. This is a spike awaiting native visual/performance evidence; swipe animations and imported packs are not implemented.

## Recovered test evidence

Read from Claude's session and `C:\dev\quire-matrix`; these are historical runs, not new tests.

| Run | Revision / device | Outcome |
| --- | --- | --- |
| 10, Nov 23 | `f01a5a0` / Android 16 emulator | Session reports 133 checks, 2 noteref-turn failures. Repeated look changes and font import/removal passed manual checks. |
| 11, Nov 25 | `13a40e1` / Android 16 emulator | 127 checks: 121 passed, 1 failed, 5 not applicable. Power Moby-Dick Pages → Scroll position check failed. |
| 12, Nov 25 | `c8b655e` / Android 16 emulator | 127 checks: 122 passed, 3 failed, 2 not applicable. Noteref forward/back and Power Moby-Dick flow-position checks failed. |
| Merged debug build | `4256b70` / Windows | Skia CMake configuration failed; no new debug APK. |

Run 11 contains layout/profile screenshots and manual logs. Run 12 contains partial gesture checks and restored gesture defaults. Neither establishes that all run 12/13 acceptance criteria passed.

## Immediate continuation

1. Build/install the new combined C1/C2 checkpoint, collect phone feedback, and verify standalone Quire opens offline without Metro. The host update succeeded according to Omer; device regression testing remains open.
2. Rerun the emulator matrix with the locally integrated #10 coverage and diagnostics. The PR remains open remotely; this work has not been pushed.
3. Diagnose noteref turns rather than assuming timing. Saved run 12 data places the stall on chapter 2, page 1 of 5, fraction 0.566883, CFI `epubcfi(/6/4!/4,/2,/20/1:144)`. The tap was at reader CSS coordinates (335, 427), near the bottom of the wide table in `02-turned.png`. The cause remains unconfirmed. Recheck the Pages → Scroll assertion changed in `3954ca1`.
4. Preserve both phone libraries during subsequent testing. Both apps were successfully updated on 2026-11-26 according to Omer; future native additions require rebuilding the APK.

## Continuation completed locally (2026-11-25)

- Recovered the merged integration branch, rewrote the current docs and preserved historical evidence. PR #10's `91cbb33` was merged locally without conflicts.
- Added `plugins/withSkiaCmakePolicy.js`: Expo prebuild writes `-DCMAKE_POLICY_VERSION_MINIMUM=3.5` for the Skia Android library only. Installed dependencies and vendored engine files are unchanged. The plugin is idempotent and applies to debug and release builds.
- Corrected text-size matrix assertions to compare each relayout against the original retained CFI, not each intermediate page start. Invalid/missing CFIs cannot pass by matching repeated fixture text. Tests exercise real foliate CFI comparisons.
- The text-size routine now uses a predictable 100/110/120/100% baseline even with a large active profile, restores the prior book override afterward, and fails explicitly if the debug setting command is unavailable.
- Failed turns now save `turn-diagnostics.json` beside the stuck-page screenshot, with state, tap coordinates, turn responses and reader events. A completely stuck book is no longer silently classified as a one-page book unless the renderer reports both book boundaries.

| New host check | Result |
| --- | --- |
| `npm test` | 172 tests: 168 passed, 0 failed, 4 skipped (downloaded books absent); includes DOM notes, fonts, CanvasKit shader compilation/rendering, CFI assertions and Expo plugin tests |
| `npx tsc --noEmit` | Passed |
| Reader bundle | Passed, pinned foliate bundle with checked patch |
| Expo Android prebuild, repeated | Passed; one scoped policy block after repetition |
| Matrix syntax and diff whitespace | Passed |
| Native build / emulator / phone | Not run: Android SDK unavailable here; phone work deferred |

Dependencies for these host checks were copied from Claude's existing installation, excluding native platform/build artifacts; this was not a fresh `npm ci`. Desktop Chromium launch was also blocked by this execution environment, so there is no new browser-rendering or Android matrix result. These are historical host-only checks; the subsequent phone update succeeded according to Omer. CI and device regression testing remain pending.

## Remaining validation and later work

- Verify offline release launch of the updated revision; native debug/release builds and phone installation were completed via the host updater, as confirmed by Omer.
- Run 12 leftovers: px-size fixtures at 100/110/120/100%, first/third pages and next chapter; Japanese vertical text vs custom gestures; battery/time-left; two-finger gesture confirmation.
- Run 13: capture/first-frame time, blank vs actual page capture, frame timing, APK growth, rapid taps, Fade/Slide/None, panel exclusion, and suppression in Scroll/fixed-layout/reduced-motion modes. Record emulator GPU mode; emulator numbers are not phone performance.
- Full lifecycle/restore/back-order/external-link checks: the quick matrix omits lifecycle.
- SQLite migration, remaining note/customization requirements, annotations/search/backup and later library features.
- iOS has no native loopback implementation and remains untested.

Use [README](README.md) for commands, [DECISIONS](DECISIONS.md) for architecture, [customization design](docs/customization.md) for the target, and [Android validation](docs/android-validation.md) for continuation. The build prompt is a roadmap, not proof of shipped features.

Quire (`app.quire.reader`) and Quire Dev (`app.quire.reader.dev`) have separate libraries. Matrix runs target Dev. Avoid `--fresh` unless deliberately resetting test data. Historical M0/M1a instructions used the old debug package.
