const { spawn } = require('child_process');
const fs = require('fs');
const bin = require('./binaries');
const { speedArgs, speedProgress, NO_AUDIO } = require('./speed-args');
const { stepError } = require('./errors');

// Re-times a downloaded file to play at `factor` (0.5 to 2). The file is re-encoded, so it is
// written to a temp file and then named `out` (the file itself, or another name). onProgress(0..1); `seconds` is the input length; stereo, mute, sharpen: see speed-args.js.
function applySpeed(file, factor, seconds, onProgress, stereo, mute, sharpen, out = file) {
  const { tmp, args } = speedArgs(file, factor, stereo, mute, sharpen);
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
        try {
          fs.renameSync(tmp, out);
          return resolve(out);
        } catch {} // the file is open elsewhere: a failure, not an uncaught error that leaves the download hanging
      }
      try {
        fs.rmSync(tmp, { force: true });
      } catch {} // locked or read-only: it stays, but the download still ends instead of hanging
      // noAudio: the file has no sound for the audio filter (index.js then re-times the video alone).
      reject(cancelled ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : Object.assign(new Error(stepError(err, 'Could not change the speed of this file.')), { noAudio: NO_AUDIO.test(err) }));
    });
  });
  const cancel = () => {
    cancelled = true;
    child.kill();
  };
  return { promise, cancel };
}

module.exports = { applySpeed };
