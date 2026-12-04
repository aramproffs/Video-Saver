const { spawn } = require('child_process');
const fs = require('fs');
const bin = require('./binaries');
const { speedArgs, speedProgress } = require('./speed-args');

// Re-times a downloaded file to play at `factor` (0.5 to 2). The file is re-encoded, so it is
// written to a temp file and swapped in. onProgress(0..1); `seconds` is the input length; stereo: see speed-args.js.
function applySpeed(file, factor, seconds, onProgress, stereo) {
  const { tmp, args } = speedArgs(file, factor, stereo);
  const child = spawn(bin.ffmpeg, args, { windowsHide: true });
  let cancelled = false;
  let err = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    const p = speedProgress(d, seconds, factor);
    if (p != null) onProgress(p);
  });
  child.stderr.on('data', (d) => (err = (err + d).slice(-2000)));

  const promise = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && !cancelled) {
        fs.renameSync(tmp, file);
        return resolve(file);
      }
      fs.rmSync(tmp, { force: true });
      reject(cancelled ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : new Error('Could not change the speed of this file.'));
    });
  });
  const cancel = () => {
    cancelled = true;
    child.kill();
  };
  return { promise, cancel };
}

module.exports = { applySpeed };
