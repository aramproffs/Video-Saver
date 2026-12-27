# Media Saver

Download videos as MP4 or MP3 from YouTube, TikTok, Facebook, Instagram, X (Twitter) and
other sites, plus TikTok slideshows, stories and sounds, on Windows, Mac and Android. (Formerly
Video Saver.) It also removes background music from videos and MP3s efficiently, keeping the voices,
right on your device. No account, no ads, no
tracking: the app talks only to the video site, and to GitHub for updates (of the app and its
download engine).

## Download

Click the link for your device. Your browser saves the file, usually in your **Downloads** folder.
Then follow the [install steps](#install) below.

| Your device | Download |
| --- | --- |
| Windows PC | **[Download for Windows](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/Media-Saver-Setup-1.4.0.exe)** |
| Mac with an Apple M chip (M1, M2, M3…) | **[Download for Mac (M chip)](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/Media-Saver-1.4.0-arm64.dmg)** |
| Mac with an Intel chip | **[Download for Mac (Intel)](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/Media-Saver-1.4.0-x64.dmg)** |
| Android phone or tablet | **[Download for Android](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/media-saver-1.4.0-universal-release.apk)** |

**Which Mac do I have?** Click the Apple menu (top left of the screen) > **About This Mac**.
"Chip: Apple M…" means an M chip; "Processor: Intel…" means Intel.

This is version 1.4.0. Want a smaller Android file?
[Most phones from 2017 on](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/media-saver-1.4.0-arm64-v8a-release.apk)
or [older 32-bit phones](https://github.com/aramproffs/Video-Saver/releases/download/v1.4.0/media-saver-1.4.0-armeabi-v7a-release.apk)
(**Download for Android** works on both). Older versions and release notes:
[all releases](https://github.com/aramproffs/Video-Saver/releases).

## Install

**Windows:** open (double-click) the downloaded `Media-Saver-Setup-<version>.exe`. The installer
is not code signed, so Windows SmartScreen may warn the first time: choose "More info", then
"Run anyway".

**Mac (macOS 13 or newer):**

1. Download the file for your Mac from the table above (**Which Mac do I have?** is right under it):
   `Media-Saver-<version>-arm64.dmg` for an M chip, `Media-Saver-<version>-x64.dmg` for Intel.
2. Open the downloaded file and drag **Media Saver** onto the **Applications** folder.
3. The app is not signed by Apple, so macOS blocks it at first. Open **Terminal** (Cmd + Space, type
   `Terminal`, press Enter), paste this line and press Enter (nothing is printed when it works):

   ```
   xattr -cr "/Applications/Media Saver.app"
   ```

   If you opened the app before this and macOS said it could not verify it, click **Done**, run the
   line, then open the app again.
4. Open Media Saver from Applications. If macOS asks to access your **Downloads** folder, click
   **Allow**: downloads are saved there (you can pick another folder in Settings).
5. Paste a link (YouTube, TikTok, Instagram...), pick MP4 or MP3 and a quality, then **Download**. Closing the
   window keeps downloads running (reopen it from the Dock or the menu bar icon); **Cmd+Q** quits.
6. When the app says a new version is out, download it, drag it into Applications (**Replace**) and
   run the Terminal line from step 3 again.

**Android (7.0 or newer):** on the phone, tap **Download for Android** above, then open the
downloaded file. Android asks to allow installing apps from your browser or file manager; Play
Protect may say the app is unknown ("More details", then "Install anyway").

The apps check this page's releases for updates and ask at every start while a new version is out
("Update available"): Windows and Android download and install it, the Mac app opens this page
(download it and replace the old one in Applications).

## What it does

- Paste a link (or share it to the app on Android) and pick MP4 or MP3. If you like, the download starts
  by itself as soon as a link is pasted
- Works with YouTube and TikTok, and with the other sites its download engine ([yt-dlp](https://github.com/yt-dlp/yt-dlp))
  reads: Facebook, Instagram, X (Twitter), Odysee and others; audio-only links are saved as
  MP3. Some sites refuse downloads at times (Rumble's bot check) or change and break until the
  engine is updated
- Video quality from 144p up to 4K (8K when the video has it), as offered by the video; MP3 at 192 kbps
- Playlists and channels (YouTube channels and Shorts tabs, TikTok profiles, playlists and
  collections): find and pick the videos, order them by views or length, download up to 3 at once;
  save a channel's profile picture or banner
- Live streams: record them and stop whenever you like
- TikTok slideshows and stories as images, a video (you choose how long each slide shows) or the
  sound; TikTok sounds as MP3
- Short and share links (vm.tiktok.com, youtu.be...) work as they are
- Clip one or several parts of a video, by dragging, by chapter or by what is said, as MP4, MP3 or GIF;
  crop or turn the picture, change playback speed (0.5x to 2x), fade or remove the sound
- Subtitles in the picture with a look you choose, inside the MP4, as a file or as plain text; the
  thumbnail as a picture
- Work on files you already have: trim, convert, sharpen or join them
- Custom file names; on Android files go to Downloads/Media Saver or a folder you pick
- Pause, resume and cancel; on Android downloads keep going with the screen off
- Queue more links while one downloads (Up next, kept when you close the app); a notification and a
  sound when each is done; sleep or shut down when everything is finished (Windows, Mac)
- Sign in to a site inside the app when a video needs an account, or import cookies (from a browser on
  Windows or Mac, or a cookies.txt file)
- Your downloads by day, with search, filters and sorting: play them in the app, rename, join, convert or
  delete several at once, or send one to your phone with a QR code (Windows, Mac); optionally locked with a PIN
- Settings and history in one file, to move them to another device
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
