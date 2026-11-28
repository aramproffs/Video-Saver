# Video Saver

Download YouTube and TikTok videos as MP4 or MP3, on Windows and Android. No account, no ads, no
tracking: the app talks only to the video site, and to GitHub to check for its own updates.

**[Download the latest version](https://github.com/aramproffs/Video-Saver/releases/latest)**

## Install

**Windows:** download `Video-Saver-Setup-<version>.exe` and run it. The installer is not code
signed, so Windows SmartScreen may warn the first time: choose "More info", then "Run anyway".

**Android (7.0 or newer):** download the APK on the phone and open it. Most phones need
`...-arm64-v8a-release.apk`; very old 32-bit phones need `...-armeabi-v7a-release.apk`; the
`...-universal-release.apk` works on both but is larger. Android asks to allow installing apps from
your browser or file manager; Play Protect may say the app is unknown ("More details", then
"Install anyway").

Both apps update themselves from this page's releases: Windows installs the new version when the
app closes, Android shows "Update available" and asks before installing.

## What it does

- Paste a link (or share it to the app on Android) and pick MP4 or MP3
- Video quality from 360p up to 4K, as offered by the video; MP3 at 192 kbps
- Playlists and channels: pick the videos, download them one after another
- Clip a part of a video, change playback speed (0.5x to 2x), save subtitles and the thumbnail
- Custom file names; files go to Downloads/Video Saver or a folder you pick
- Pause, resume and cancel; on Android downloads keep going with the screen off
- History with search and filters, optionally locked with a PIN
- Light and dark theme

## Use it fairly

Only download videos you have the right to keep, such as your own uploads or videos whose creators
allow it. Downloading may be against the video site's terms of service; you are responsible for
how you use this app.

## Build from source

Node.js and `npm install`, then:

- Windows: `npm start` to run, `npm run dist` for the installer
- Android: see [ANDROID.md](ANDROID.md)
- Publishing an update: see [RELEASING.md](RELEASING.md)
- Where everything is: [STRUCTURE.md](STRUCTURE.md)

## License

Free software under the [GNU General Public License v3](LICENSE): you may use, change and share it,
as long as shared versions stay under the same license. Video Saver is built on yt-dlp, FFmpeg,
Electron, Capacitor and youtubedl-android; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
