// Runs ffmpeg into `tmp` and swaps it in for `file` on success (a failed or canceled run leaves
// nothing). onProgress(0..1) against `seconds` of output. Android swaps in mobile/web/ffmpeg.js.
const { spawn } = require('child_process');
const fs = require('fs');
const bin = require('./binaries');
const { speedProgress, oneImage } = require('./speed-args');
const { stepError } = require('./errors');

// error: the message of a failure (a full disk has its own).
function runFfmpeg(args, { tmp, file, seconds, onProgress = () => {}, error }) {
  const child = spawn(bin.ffmpeg, ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, ...oneImage(tmp), tmp], { windowsHide: true });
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

// Records into `file` until the source ends, stop() or cancel(): never fails, but says how much there is ({ seconds, bytes }).
// onProgress gets the same while it runs.
function runLive(args, file, onProgress) {
  const child = spawn(bin.ffmpeg, ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, file], { windowsHide: true });
  const now = { seconds: 0, bytes: 0 };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    now.seconds = Number(d.match(/out_time_us=(\d+)/g)?.pop().split('=')[1] || now.seconds * 1e6) / 1e6;
    now.bytes = Number(d.match(/total_size=(\d+)/g)?.pop().split('=')[1] || now.bytes);
    onProgress({ ...now });
  });
  child.stderr.resume();
  child.stdin.on('error', () => {}); // it has ended already
  const promise = new Promise((resolve) => {
    child.on('error', () => resolve(now));
    child.on('close', () => resolve({ ...now, bytes: fs.existsSync(file) ? fs.statSync(file).size : 0 }));
  });
  let killing;
  const stop = () => {
    child.stdin.write('q'); // ffmpeg ends the file itself
    killing ??= setTimeout(() => child.kill(), 4000);
  };
  promise.then(() => clearTimeout(killing));
  return { promise, stop, cancel: () => child.kill() };
}

// What ffmpeg prints about a file (`ffmpeg -i`: container, duration, streams), for files on this device
// (local-file.js); '' when it cannot run. before / after: options around the input (a test encode to "-f null -",
// whose stats it then prints too). Its promise has a cancel(), for one that takes long.
function probe(file, before = [], after = []) {
  const child = spawn(bin.ffmpeg, ['-hide_banner', ...before, '-i', file, ...after], { windowsHide: true });
  const promise = new Promise((resolve) => {
    let text = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => (text += d));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(text));
  });
  return Object.assign(promise, { cancel: () => child.kill() });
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

module.exports = { runFfmpeg, runLive, probe, frame };
