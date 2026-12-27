const { Notification, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const prefs = require('./prefs');
const appWindow = require('./app-window');

const recent = []; // kept: a notification the garbage collector takes no longer answers a click

// file: the saved file, which a click shows in its folder (the app when it is gone, or for a failure). Android's
// notification opens it (uri).
function notify(title, body, ok, { file = '', uri = '' } = {}) {
  const p = prefs.get();
  if (!p.notifications || !Notification.isSupported()) return;
  // Silent: the app plays its own sound when "Play sound" is on, except Android's channel sound ('system').
  // Failures are always silent.
  const silent = !(ok && p.sound && p.doneSound === 'system');
  const n = new Notification({ title, body, silent, uri });
  n.on('click', () => (file && fs.existsSync(file) ? shell.showItemInFolder(file) : appWindow.show()));
  recent.push(n);
  if (recent.length > 20) recent.shift();
  n.show();
}

// One notification per finished download, or one summary for a playlist. Pauses and cancels stay quiet.
function notifyResult(r) {
  if (r.paused || r.cancelled) return;
  if (r.batch) {
    const skipped = r.skipped.length ? ` ${r.skipped.length} skipped.` : '';
    return notify(r.local ? 'Files saved' : 'List download finished', `${r.local ? 'Saved' : 'Downloaded'} ${r.done} of ${r.total}.${skipped}`, r.done > 0, { file: r.file, uri: r.uri }); // also channels, profiles
  }
  // A file on this device (r.local) was saved, not downloaded.
  if (r.ok) return notify(`${r.local ? 'Saved' : 'Download complete'}: ${r.result.parts ? `${r.result.parts.length} ${r.result.format === 'subs' ? 'subtitle files' : r.result.clip ? (r.result.parts.length === 1 ? 'part' : 'parts') : r.result.parts.length === 1 ? 'chapter' : 'chapters'} of ${r.result.title}` : path.basename(r.result.file)}`, '', true, r.result);
  notify(`${r.local ? 'Could not save' : 'Download failed'}: ${r.title || 'video'}`, r.error, false);
}

module.exports = { notifyResult };
