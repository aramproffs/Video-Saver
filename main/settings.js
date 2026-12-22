const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = path.join(app.getPath('userData'), 'settings.json');
let data;
let broken = false; // settings.json existed but could not be read (main/self-check.js reports it)

// Missing fields read as defaults. An unreadable file is kept as settings.json.bak and the app starts fresh.
function get() {
  if (!data) {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); // some editors add a BOM
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Not a settings object');
    } catch (e) {
      saved = {};
      if (e.code !== 'ENOENT') {
        broken = true;
        try {
          fs.copyFileSync(file, `${file}.bak`);
        } catch {}
      }
    }
    data = { saveDir: app.getPath('downloads'), theme: 'system', history: [], ...saved };
    if (!Array.isArray(data.history)) data.history = [];
  }
  return data;
}

// Changes apply in memory at once; the file is written 300 ms after the last one (a burst of
// progress/history/window changes costs one write) and before the app quits.
let timer = null;
function save(patch) {
  Object.assign(get(), patch);
  clearTimeout(timer);
  timer = setTimeout(flush, 300);
  return data;
}

// Written next to it, then swapped in, so a crash or power cut never leaves half a file (the history with it). A
// failed write (disk full, the file held by another program) is tried again.
function flush() {
  clearTimeout(timer);
  timer = null;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    timer = setTimeout(flush, 5000);
  }
}

app.on('will-quit', () => timer && flush());

module.exports = { get, save, flush, unreadable: () => (get(), broken) };
