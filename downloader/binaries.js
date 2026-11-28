const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const bundled = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), 'bin', exe);
const ytdlp = path.join(app.getPath('userData'), 'bin', exe);
const ffmpeg = require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');

let ready;

// The bundled copy lives in a read-only place, so run a writable copy that `yt-dlp -U` can replace.
function prepare() {
  ready ??= (async () => {
    if (!fs.existsSync(ytdlp)) {
      await fs.promises.mkdir(path.dirname(ytdlp), { recursive: true });
      await fs.promises.copyFile(bundled, ytdlp);
      await fs.promises.chmod(ytdlp, 0o755);
    }
    await new Promise((resolve) => execFile(ytdlp, ['-U'], { timeout: 30000, windowsHide: true }, resolve));
  })().catch(() => {});
  return ready;
}

module.exports = { ytdlp, ffmpeg, prepare };
