// Remove music's model step on desktop: music-worker.js in a child process (Electron run as Node), bundled
// model in resources/models (models/ in development). Android swaps in mobile/web/music-model.js.
const { app } = require('electron');
const { fork } = require('child_process');
const path = require('path');
const { stepError } = require('./errors');

const MODEL = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), 'models', 'UVR-MDX-NET-Voc_FT.onnx');

// input: raw 44.1 kHz stereo float32; writes the voices to output the same way. reset: see music-worker.js.
// onProgress(0..1). A failure rejects with `error`; a cancel kills the process.
function separate(input, output, { reset, onProgress, error }) {
  const child = fork(path.join(__dirname, 'music-worker.js'), [MODEL, input, output, reset ? '1' : '0'], {
    silent: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  let cancelled = false;
  let err = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    const p = d.match(/P\|([\d.e-]+)\s*$/);
    if (p) onProgress(Number(p[1]));
  });
  child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  const promise = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 && !cancelled ? resolve() : reject(cancelled ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : new Error(stepError(err, error)))));
  });
  const cancel = () => {
    cancelled = true;
    child.kill();
  };
  return { promise, cancel };
}

module.exports = { separate };
