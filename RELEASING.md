# Releasing a desktop update

Installed copies (0.2.0 and later) check the GitHub releases of `aramproffs/Video-Saver` at start and
every 6 hours. A newer release downloads in the background and installs when the app quits.
Nothing secret is inside the app: the repository and its releases are public.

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
