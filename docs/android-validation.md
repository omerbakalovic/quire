# Android build and validation handoff

Recovered 2026-11-25 from Claude's local Quire session and `C:\dev\quire-matrix`. On 2026-11-26 Omer confirmed the host updater successfully updated both Quire and Quire Dev after the Skia module-name fix in `a9b9ae0`. Build/install is complete by user confirmation; functional regression testing and offline release launch verification remain pending. Code and documentation are committed locally on `codex/resume-android`, not yet pushed to GitHub.

## Current C6b handoff (2026-11-28)

The earlier successful update predates the current C6b checkpoint. Run the host updater from this checkout to build/install both apps without clearing data. ADB remains blocked in the agent. Later emulator runs completed the C2 checks. After installing this checkpoint, validate C6b pill colors, shelf background, title fonts, preview parity and persisted settings, then recheck reader navigation. No new installation is claimed by this documentation update.

## Earlier build failure

The integration branch already includes PR #8 and #9 at `4256b70`. The last recovered Claude debug build selected CMake 4.1.2 using `android/local.properties`. Skia 2.14.0's `android/CMakeLists.txt` requests compatibility with 3.4.1. CMake 4 rejects compatibility below 3.5, so configuration fails before an APK is produced. Evidence: `C:\dev\quire-matrix\phone-build.log`, `BUILD FAILED in 50s`.

The resumed branch adds `plugins/withSkiaCmakePolicy.js`, registered in `app.config.ts`. It adds `-DCMAKE_POLICY_VERSION_MINIMUM=3.5` only to the Skia library's native arguments. [CMake's documented policy override](https://cmake.org/cmake/help/latest/variable/CMAKE_POLICY_VERSION_MINIMUM.html) supports this compatibility setting. The explicit argument works on reconfiguration as well as new build trees; no installed dependency or generated native file needs a manual patch.

The first host build of `d65d495` failed after 577 tasks because Expo calls this module `shopify_react-native-skia`, while the original plugin selected only `react-native-skia`. The corrected plugin supports both names and upgrades previously generated blocks. Three plugin tests, Expo prebuild, and execution of the generated Groovy block against both names and an unrelated module passed. Re-running the actual failed Skia CMake configuration with the policy argument completed configuration and generation successfully. This is not a full APK build: the agent's Gradle attempt could not open the host wrapper cache lock (access denied). Omer subsequently confirmed successful updating through the host updater.

## Host checks

```powershell
npm ci
npm test
npx tsc --noEmit
npm run reader
npx expo prebuild --platform android --no-install
```

Preserve `android/local.properties` across prebuild if it contains the SDK/CMake paths. For native builds, use JDK 17 and an installed Android SDK; see the historical toolchain notes in DECISIONS.md. The resumed session has Node 22.17.0, JDK 17 and desktop CMake 3.30.3; the old Android SDK path is unavailable in its execution environment. ADB could not start its daemon. These environment limits are not app test failures.

## Native validation when available

1. Both phone apps have been updated successfully according to Omer. For emulator validation, build Quire Dev for `x86_64`; rebuild phone (`arm64-v8a`) and standalone release (`npm run apk`) when native code changes. New Skia, Worklets, Reanimated and battery code cannot be tested using only a Metro restart.
2. Keep Quire Dev (`app.quire.reader.dev`) separate from Quire (`app.quire.reader`). Do not clear the everyday library. Use an explicit serial when multiple devices exist; `--fresh` intentionally resets test data.
3. Start Metro, then `npm run phone-matrix -- --quick --keep-emulator`. Without `--phone` the matrix uses the emulator. This branch includes #10 locally: px-size regression checks and imports of missing fixtures without clearing existing data. Use this checkout's Metro code so the debug setting response includes the previous override for restoration.
4. If noteref turns fail, rerun `--only noteref --skip-notes --skip-taps --skip-size`. The routine now saves `turn-diagnostics.json` with the state, tap points and reader events beside `02-turned.png`, before later checks move the book. Determine whether the tap hits a link or a wide table before changing gesture logic.
5. Complete run 12 leftovers: first/third-page px sizing and next-chapter scale, Japanese vertical writing vs swipe actions, battery/time-left and two-finger gestures. Restore gesture defaults afterward.
6. Complete the animation spike: about 20 turns each for None/Slide/Fade, capture time, first-frame delay, frame counts/duration, APK growth, five rapid taps, actual text in captured image, panel exclusion, Scroll/fixed-layout suppression and reduced motion. Record emulator GPU mode. Restore None after measurements.
7. Run full lifecycle checks separately; quick mode omits them. For a release, verify opening offline without Metro before handing it to the user.

Raw run 11/12 summaries are outside Git under `C:\dev\quire-matrix`; their counts and known failures are summarized in PROGRESS.md. A historical green test run does not validate a later merged APK.

## Updating both apps from the Windows host

On 2026-11-26 the user confirmed Windows detected the phone and USB debugging/install were enabled. The agent session still could not start its ADB daemon or access the host SDK. No apps were installed in that session.

The first updater attempt also failed in host PowerShell because the SDK path was wrong. The SDK was subsequently found at `%USERPROFILE%\AppData\Local\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\Android\Sdk`: Windows redirects the Store-packaged Claude app's local storage. The updater now searches `Claude_*` package directories as well as explicit/environment/default SDK paths. SDK discovery was verified against the real `platform-tools\adb.exe`; ADB startup remains blocked in the agent session. A connected-device notification does not depend on the updater finding the Android SDK.

From ordinary Windows PowerShell, run:

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "C:\Users\media\OneDrive\Desktop\Quire EPUB Reader\quire\scripts\update-phone.ps1"
```

`-CheckOnly` checks SDK access, the authorized arm64 phone and source revision without building or installing. `-SdkPath` and `-Serial` select an SDK/device explicitly when needed.

The updater clones the committed revision into a new short directory under `C:\workspace`, installs complete dependencies, runs tests and TypeScript, bundles the reader, prebuilds Android, and builds both arm64 APKs. It saves a PowerShell transcript to `update-phone.log` in that build directory and prints the path even after failure. It preserves the previous local debug signing key when present and uses `adb install -r`; it never uninstalls or clears app data. Both APKs must exist before installation starts. It then starts Metro for Quire Dev and launches standalone Quire. Close an existing Metro on port 8081 first; the updater will not terminate it.

The script's syntax was checked, but the host build/install path has not been executed by the agent. If one installation fails, earlier successful installations remain; the console says which completed. Keep the phone unlocked for HyperOS confirmations.
