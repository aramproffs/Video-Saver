# Releasing an update

Both apps update from the GitHub releases of `aramproffs/Video-Saver` (the repository keeps its old
name; the app is now called Media Saver); nothing secret is inside them, the repository and its
releases are public.

- Windows (0.2.0 and later) checks at start and every 6 hours; a newer release downloads in the
  background and installs when the app quits.
- Mac checks the same way but only says a newer version is out (notification, and Settings > About
  with Download): macOS installs updates by itself only for apps signed with an Apple Developer ID
  (paid Apple Developer Program), and this build is not.
- Android (0.2.0 and later) checks at start and offers "Update available"; it downloads the APK for
  the phone's CPU and Android's installer asks to confirm. The APKs must be signed with the release
  keystore (see ANDROID.md), otherwise Android refuses the update.

One release holds all three: the Windows and Mac files below plus the three release APKs from
`npm run android:release` (`dist/android/media-saver-<version>-{arm64-v8a,armeabi-v7a,universal}-release.apk`).
Attach them to the same release (by hand; `npm run release:desktop` uploads only the Windows files).

1. Raise `version` in `package.json` (for example 0.2.0 to 0.3.0). The Android build uses the same version.
2. Build: `npm run dist`. This writes to `dist/`:
   - `Media-Saver-Setup-<version>.exe`
   - `Media-Saver-Setup-<version>.exe.blockmap`
   - `latest.yml` (version and checksum; the app reads this to find the update)
3. Mac (it cannot be built on Windows, so GitHub's Macs build it): commit and push, then on GitHub
   Actions > Mac app > Run workflow. It uploads `Media-Saver-<version>-arm64.dmg` (Apple silicon),
   `Media-Saver-<version>-x64.dmg` (Intel), their `.blockmap` files and `latest-mac.yml` to the draft
   release `v<version>`, making the draft if there is none yet. It never adds to a published release,
   so run it before step 4.
4. Publish one of two ways:
   - **By hand:** on GitHub, Releases > the draft `v<version>` > Edit, upload the three files above,
     Publish release.
   - **From the command line:** create a GitHub token with access to this repository's contents, then
     in PowerShell `$env:GH_TOKEN = '<token>'` and `npm run release:desktop`. This builds and uploads
     a draft release; open it on GitHub and click Publish. Keep the token on this computer only,
     never in the project.

Only a published (not draft) release is offered to installed apps. The installer is not code
signed, so Windows SmartScreen may warn on a fresh install ("More info", then "Run anyway");
automatic updates do not show that warning. The Mac app is not signed by Apple either; README.md
gives Mac users the Terminal command that lets it open.
