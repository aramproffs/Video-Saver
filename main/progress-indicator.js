const { app } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');

// Stages without a meaningful percent show the indeterminate state instead.
const BUSY = /Starting|Finishing|Waiting|Retrying|Resuming/;
let clearTimer = null;

function bar(value, mode) {
  const win = appWindow.get();
  if (!win || win.isDestroyed()) return;
  clearTimeout(clearTimer);
  win.setProgressBar(value, mode ? { mode } : undefined);
}

// Mirrors a progress event (the same one the renderer gets) onto the taskbar / dock icon.
// Playlists show overall progress: (finished items + current item) / total.
function track(p) {
  if (p.paused) return bar(1, 'paused');
  if (!p.stage) return; // status-only playlist events
  if (p.percent == null || BUSY.test(p.stage)) return bar(2, 'indeterminate');
  const value = p.batch ? (p.batch.index + p.percent) / p.batch.total : p.percent;
  bar(value, 'normal');
}

// Clears when done; failures show the error state for a few seconds where supported (Windows).
function finish(r) {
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
