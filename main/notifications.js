const { Notification } = require('electron');
const path = require('path');
const prefs = require('./prefs');
const appWindow = require('./app-window');

function notify(title, body, ok) {
  const p = prefs.get();
  if (!p.notifications || !Notification.isSupported()) return;
  // Silent: the app plays its own sound when "Play sound" is on, except Android's channel sound ('system').
  // Failures are always silent.
  const silent = !(ok && p.sound && p.doneSound === 'system');
  const n = new Notification({ title, body, silent });
  n.on('click', appWindow.show);
  n.show();
}

// One notification per finished download, or one summary for a playlist. Pauses and cancels stay quiet.
function notifyResult(r) {
  if (r.paused || r.cancelled) return;
  if (r.batch) {
    const skipped = r.skipped.length ? ` ${r.skipped.length} skipped.` : '';
    return notify('Playlist download finished', `Downloaded ${r.done} of ${r.total}.${skipped}`, r.done > 0);
  }
  if (r.ok) return notify(`Download complete: ${path.basename(r.result.file)}`, '', true);
  notify(`Download failed: ${r.title || 'video'}`, r.error, false);
}

module.exports = { notifyResult };
