# Releasing an update

The apps update from the GitHub releases of `aramproffs/Video-Saver` (the repository keeps its old
name; the app is now called Media Saver); nothing secret is inside them, the repository and its
releases are public.

- Windows (0.2.0 and later) checks at start and every 6 hours; a newer release downloads in the
  background. Up to 1.0.0 it installs when the app quits; later versions ask at every start like
  Android ("Update available": Update restarts into it, Not now installs nothing).
- Mac checks the same way but only says a newer version is out (the same pop-up after 1.0.0, a
  notification before, and Settings > About with Download): macOS installs updates by itself only
  for apps signed with an Apple Developer ID (paid Apple Developer Program), and this build is not.
- Android (0.2.0 and later) checks at start and offers "Update available" (after 1.0.0 at every
  start; up to 1.0.0 "Not now" skipped 3 days); it downloads the APK for the phone's CPU and
  Android's installer asks to confirm. The APKs must be signed with the release keystore (see
  ANDROID.md), otherwise Android refuses the update.

One release holds all three: the Windows and Mac files below plus the three release APKs from
`npm run android:release` (`dist/android/media-saver-<version>-{arm64-v8a,armeabi-v7a,universal}-release.apk`).
Attach them to the same release (by hand; `npm run release:desktop` uploads only the Windows files).

1. Raise `version` in `package.json` (for example 0.2.0 to 0.3.0). The Android build uses the same version.
2. Build: `npm run dist`. It fetches the latest yt-dlp first, then writes to `dist/`:
   - `Media-Saver-Setup-<version>.exe`
   - `Media-Saver-Setup-<version>.exe.blockmap`
   - `latest.yml` (version and checksum; the app reads this to find the update)
3. Mac (it cannot be built on Windows, so a GitHub Mac builds it): commit and push, then on GitHub
   Actions > Mac app > Run workflow (or `gh workflow run mac.yml`). It builds
   `Media-Saver-<version>-arm64.dmg` (Apple silicon) and `Media-Saver-<version>-x64.dmg` (Intel),
   checks that each holds programs for its chip, starts the app the build Mac can run (on the default
   Intel Mac, the Intel one) and keeps the DMGs, their `.blockmap` files and `latest-mac.yml` as the
   run's "mac" artifact (`gh run download <run id> -n mac`). They go into the release in step 4 too.
4. Publish one of three ways:
   - **By hand:** on GitHub, Releases > Draft a new release, tag `v<version>`, upload the files above,
     Publish release.
   - **With GitHub CLI** (`gh`, signed in): `gh release create v<version> --title "Media Saver <version>"
     --notes-file <notes> <all the files>`.
   - **From the command line:** create a GitHub token with access to this repository's contents, then
     in PowerShell `$env:GH_TOKEN = '<token>'` and `npm run release:desktop`. This builds and uploads
     a draft release; open it on GitHub and click Publish. Keep the token on this computer only,
     never in the project.
   Write what is new as the first bullet list (`- ...`) of the release notes: the update pop-up shows
   that list under "What's new" (versions after 1.0.1). Lists after it, such as the install files, are
   not shown.
5. In `README.md`, change the version in the Download section (the "This is version" line and every
   link) to the new version, then commit and push.

Only a published (not draft) release is offered to installed apps. The installer is not code
signed, so Windows SmartScreen may warn on a fresh install ("More info", then "Run anyway");
automatic updates do not show that warning. The Mac app is not signed by Apple either: Mac users
run `xattr -cr "/Applications/Media Saver.app"` once in Terminal (and after each new version) so
macOS lets it open.
