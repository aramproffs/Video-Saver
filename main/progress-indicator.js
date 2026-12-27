const { app } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');

// Stages without a meaningful percent show the indeterminate state instead.
const BUSY = /Starting|Finishing|Waiting|Retrying|Resuming/;
let clearTimer = null;
let shown = -1; // what the taskbar shows; -1: nothing

function bar(value, mode) {
  const win = appWindow.get();
  if (!win || win.isDestroyed()) return;
  clearTimeout(clearTimer);
  // Only Windows has a look for these two: elsewhere a paused bar stays where it was, and a failed one goes.
  if (process.platform !== 'win32' && /paused|error/.test(mode)) value = mode === 'paused' && shown <= 1 ? shown : -1;
  shown = value;
  win.setProgressBar(value, mode ? { mode } : undefined);
}

// Mirrors a progress event (the same one the renderer gets) onto the taskbar / dock icon.
// Playlists show overall progress: (finished items + current item) / total.
function track(p) {
  if (p.recording) return; // a live stream has no end to count to
  if (p.paused || p.batch?.paused) return bar(1, 'paused'); // a paused list lets what ffmpeg works on end
  if (!p.stage) return; // status-only playlist events
  if (p.percent == null || BUSY.test(p.stage)) return bar(2, 'indeterminate');
  const value = p.batch?.percent ?? p.percent;
  bar(value, 'normal');
}

// Clears when done; failures show the error state for a few seconds where supported (Windows).
function finish(r) {
  if (r.recording && shown !== -1) return; // what shows is the download next to it
  if (r.paused) return bar(1, 'paused');
  if (!r.ok && !r.cancelled) {
    bar(1, 'error');
    clearTimer = setTimeout(() => bar(-1), 4000);
    return;
  }
  bar(-1);
}

// macOS: the dock badge shows how many downloads are running.
activity.on('count', (n) => app.dock?.setBadge(n ? String(n) : ''));

module.exports = { track, finish };
