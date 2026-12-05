# Media Saver

Download YouTube and TikTok videos as MP4 or MP3, plus TikTok slideshows, stories and sounds, on
Windows, Mac and Android. (Formerly Video Saver.) No account, no ads, no
tracking: the app talks only to the video site, and to GitHub for updates (of the app and its
download engine).

**[Download the latest version](https://github.com/aramproffs/Video-Saver/releases/latest)**

## Install

**Windows:** download `Media-Saver-Setup-<version>.exe` and run it. The installer is not code
signed, so Windows SmartScreen may warn the first time: choose "More info", then "Run anyway".

**Mac (macOS 12 or newer):** download `Media-Saver-<version>-arm64.dmg` for Apple silicon (M1 and
newer) or `Media-Saver-<version>-x64.dmg` for Intel (Apple menu > About This Mac shows "Chip" or
"Processor"), open it and drag Media Saver to Applications. The app is not signed by Apple, so macOS
blocks it until you run this once in Terminal (again after installing a new version):

```
xattr -cr "/Applications/Media Saver.app"
```

**Android (7.0 or newer):** download the APK on the phone and open it. Most phones need
`...-arm64-v8a-release.apk`; very old 32-bit phones need `...-armeabi-v7a-release.apk`; the
`...-universal-release.apk` works on both but is larger. Android asks to allow installing apps from
your browser or file manager; Play Protect may say the app is unknown ("More details", then
"Install anyway").

The apps check this page's releases for updates: Windows installs the new version when the app
closes, Android shows "Update available" and asks before installing, the Mac app says when a new
version is out (download it and replace the old one in Applications).

## What it does

- Paste a link (or share it to the app on Android) and pick MP4 or MP3
- Video quality from 144p up to 4K (8K when the video has it), as offered by the video; MP3 at 192 kbps
- Playlists and channels (YouTube channels and Shorts tabs, TikTok profiles, playlists and
  collections): pick the videos, download them one after another; save a channel's profile picture
  or banner
- TikTok slideshows and stories as images, a video or the sound; TikTok sounds as MP3
- Short and share links (vm.tiktok.com, youtu.be...) work as they are
- Clip a part of a video, change playback speed (0.5x to 2x), save subtitles and the thumbnail
- Custom file names; on Android files go to Downloads/Media Saver or a folder you pick
- Pause, resume and cancel; on Android downloads keep going with the screen off
- Queue more links while one downloads (Up next); a notification and a sound when each is done
- Sign-in cookies for videos that need an account (import from a browser on Windows or Mac, or a
  cookies.txt file)
- History with search and filters, optionally locked with a PIN
- Light, dark and dark blue themes, or follow the system

## Use it fairly

Only download videos you have the right to keep, such as your own uploads or videos whose creators
allow it. Downloading may be against the video site's terms of service; you are responsible for
how you use this app.

## Build from source

Node.js and `npm install`, then:

- Windows: `npm start` to run, `npm run dist` for the installer
- Mac: on a Mac, `npm start` to run, `npx electron-builder --mac` for the DMG; without a Mac, the
  "Mac app" workflow on GitHub builds it (see RELEASING.md)
- Android: see [ANDROID.md](ANDROID.md)
- Publishing an update: see [RELEASING.md](RELEASING.md)
- Where everything is: [STRUCTURE.md](STRUCTURE.md)

## License

Free software under the [GNU General Public License v3](LICENSE): you may use, change and share it,
as long as shared versions stay under the same license. Media Saver is built on yt-dlp, FFmpeg,
Electron, Capacitor and youtubedl-android; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
