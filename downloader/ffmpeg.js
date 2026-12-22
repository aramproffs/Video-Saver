// Runs ffmpeg into `tmp` and swaps it in for `file` on success (a failed or canceled run leaves
// nothing). onProgress(0..1) against `seconds` of output. Android swaps in mobile/web/ffmpeg.js.
const { spawn } = require('child_process');
const fs = require('fs');
const bin = require('./binaries');
const { speedProgress } = require('./speed-args');
const { stepError } = require('./errors');

// error: the message of a failure (a full disk has its own).
function runFfmpeg(args, { tmp, file, seconds, onProgress = () => {}, error }) {
  const child = spawn(bin.ffmpeg, ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp], { windowsHide: true });
  let cancelled = false;
  let err = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    const p = speedProgress(d, seconds, 1);
    if (p != null) onProgress(p);
  });
  child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  const promise = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && !cancelled) {
        try {
          fs.renameSync(tmp, file);
          return resolve(file);
        } catch {} // the file is open elsewhere: a failure, not an uncaught error that leaves the download hanging
      }
      try {
        fs.rmSync(tmp, { force: true });
      } catch {} // locked or read-only: it stays, but the download still ends instead of hanging
      reject(cancelled ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : new Error(stepError(err, error)));
    });
  });
  const cancel = () => {
    cancelled = true;
    child.kill();
  };
  return { promise, cancel };
}

// What ffmpeg prints about a file (`ffmpeg -i`: container, duration, streams), for files on this device
// (local-file.js); '' when it cannot run. before / after: options around the input (a test encode to "-f null -",
// whose stats it then prints too).
function probe(file, before = [], after = []) {
  return new Promise((resolve) => {
    const child = spawn(bin.ffmpeg, ['-hide_banner', ...before, '-i', file, ...after], { windowsHide: true });
    let text = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => (text += d));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(text));
  });
}

// One picture of a file on this device as a JPEG data: URL (args: ffmpeg's input and picture options), '' when ffmpeg
// fails: its preview and history thumbnail (local-file.js).
function frame(file, args) {
  return new Promise((resolve) => {
    const child = spawn(bin.ffmpeg, ['-hide_banner', ...args, '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'], { windowsHide: true });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.resume();
    child.on('error', () => resolve(''));
    child.on('close', (code) => resolve(code === 0 && chunks.length ? `data:image/jpeg;base64,${Buffer.concat(chunks).toString('base64')}` : ''));
  });
}

module.exports = { runFfmpeg, probe, frame };
