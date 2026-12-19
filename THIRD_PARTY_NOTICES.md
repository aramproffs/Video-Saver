# Third-party software

Media Saver is free software under the GNU General Public License v3 (see `LICENSE`). Its source
code is at https://github.com/aramproffs/Video-Saver. It includes the programs and libraries below,
each under its own license.

## Both apps

| Part | License | Source |
| --- | --- | --- |
| yt-dlp (downloads videos; updates itself on launch) | The Unlicense; its Windows and Mac builds bundle Python (PSF License) and other libraries listed in yt-dlp's `THIRD_PARTY_LICENSES.txt` | https://github.com/yt-dlp/yt-dlp |
| FFmpeg (merges and converts files, playback speed) | GNU GPL v3 (builds with libx264 and other GPL parts) | https://github.com/FFmpeg/FFmpeg |
| Tabler Icons (icon shapes in the interface) | MIT | https://github.com/tabler/tabler-icons |
| UVR-MDX-NET Voc_FT model (Remove music), by the Ultimate Vocal Remover team | Distributed by Ultimate Vocal Remover with its public models; UVR's own code is MIT | https://github.com/Anjok07/ultimatevocalremovergui , model file: https://github.com/TRvlvr/model_repo/releases/tag/all_public_uvr_models |
| KUIELab MDX-Net (the network the model uses) | MIT | https://github.com/kuielab/mdx-net |

## Desktop app (Windows and Mac)

| Part | License | Source |
| --- | --- | --- |
| Electron (includes Chromium and Node.js; their notices ship as `LICENSES.chromium.html` and `LICENSE.electron.txt` next to the app, on Mac inside it) | MIT, plus Chromium's licenses | https://github.com/electron/electron |
| FFmpeg 6.1.1 "essentials" build by gyan.dev, through ffmpeg-static (Windows) | GNU GPL v3 | Exact source: https://github.com/FFmpeg/FFmpeg/commit/e38092ef93 ; build: https://www.gyan.dev/ffmpeg/builds/ ; package: https://github.com/eugeneware/ffmpeg-static |
| FFmpeg builds by evermeet.cx (Intel) and osxexperts.net (Apple silicon), through ffmpeg-static (Mac) | GNU GPL v3 | Source: https://github.com/FFmpeg/FFmpeg ; builds: https://evermeet.cx/ffmpeg/ , https://osxexperts.net/ ; package: https://github.com/eugeneware/ffmpeg-static |
| electron-updater | MIT | https://github.com/electron-userland/electron-builder |
| ONNX Runtime 1.23.2, through onnxruntime-node (runs the Remove music model) | MIT | https://github.com/microsoft/onnxruntime |

## Android app

| Part | License | Source |
| --- | --- | --- |
| youtubedl-android 0.18.1 (bundles Python, yt-dlp, FFmpeg and QuickJS for Android) | GNU GPL v3 | https://github.com/yausername/youtubedl-android (published as `io.github.junkfood02.youtubedl-android`, https://github.com/JunkFood02/youtubedl-android) |
| Python for Android (inside youtubedl-android) | PSF License | https://www.python.org |
| QuickJS (inside youtubedl-android) | MIT | https://bellard.org/quickjs/ |
| Capacitor and @capacitor/app | MIT | https://github.com/ionic-team/capacitor |
| AndroidX libraries, Kotlin coroutines | Apache License 2.0 | https://developer.android.com/jetpack/androidx , https://github.com/Kotlin/kotlinx.coroutines |
| ONNX Runtime for Android 1.23.2 (runs the Remove music model) | MIT | https://github.com/microsoft/onnxruntime |
| scrypt-js (history PIN), buffer | MIT | https://github.com/ricmoo/scrypt-js , https://github.com/feross/buffer |

Full license texts: GNU GPL v3 in `LICENSE`; the MIT, Apache 2.0, PSF and Unlicense texts are in the
source repositories above.
