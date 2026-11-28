# Releasing an update

Both apps update from the GitHub releases of `aramproffs/Video-Saver`; nothing secret is inside
them, the repository and its releases are public.

- Desktop (0.2.0 and later) checks at start and every 6 hours; a newer release downloads in the
  background and installs when the app quits.
- Android (0.2.0 and later) checks at start and offers "Update available"; it downloads the APK for
  the phone's CPU and Android's installer asks to confirm. The APKs must be signed with the release
  keystore (see ANDROID.md), otherwise Android refuses the update.

One release holds both: the desktop files below plus the three release APKs from
`npm run android:release` (`dist/android/video-saver-<version>-{arm64-v8a,armeabi-v7a,universal}-release.apk`).
Attach them to the same release (by hand; `npm run release:desktop` uploads only the desktop files).

1. Raise `version` in `package.json` (for example 0.2.0 to 0.3.0). The Android build uses the same version.
2. Build: `npm run dist`. This writes to `dist/`:
   - `Video-Saver-Setup-<version>.exe`
   - `Video-Saver-Setup-<version>.exe.blockmap`
   - `latest.yml` (version and checksum; the app reads this to find the update)
3. Publish one of two ways:
   - **By hand:** on GitHub, Releases > Draft a new release, tag `v<version>`, upload the three files
     above, Publish release.
   - **From the command line:** create a GitHub token with access to this repository's contents, then
     in PowerShell `$env:GH_TOKEN = '<token>'` and `npm run release:desktop`. This builds and uploads
     a draft release; open it on GitHub and click Publish. Keep the token on this computer only,
     never in the project.

Only a published (not draft) release is offered to installed apps. The installer is not code
signed, so Windows SmartScreen may warn on a fresh install ("More info", then "Run anyway");
automatic updates do not show that warning.
