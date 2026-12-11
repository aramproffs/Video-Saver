// Runs ffmpeg into `tmp` and swaps it in for `file` on success (a failed or canceled run leaves
// nothing). onProgress(0..1) against `seconds` of output. Android swaps in mobile/web/ffmpeg.js.
const { spawn } = require('child_process');
const fs = require('fs');
const bin = require('./binaries');
const { speedProgress } = require('./speed-args');

function runFfmpeg(args, { tmp, file, seconds, onProgress = () => {}, error }) {
  const child = spawn(bin.ffmpeg, ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp], { windowsHide: true });
  let cancelled = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    const p = speedProgress(d, seconds, 1);
    if (p != null) onProgress(p);
  });
  child.stderr.resume();
  const promise = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && !cancelled) {
        try {
          fs.renameSync(tmp, file);
          return resolve(file);
        } catch {} // the file is open elsewhere: a failure, not an uncaught error that leaves the download hanging
      }
      fs.rmSync(tmp, { force: true });
      reject(cancelled ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : new Error(error));
    });
  });
  const cancel = () => {
    cancelled = true;
    child.kill();
  };
  return { promise, cancel };
}

module.exports = { runFfmpeg };
