const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = path.join(app.getPath('userData'), 'settings.json');
let data;
let broken = false; // settings.json existed but could not be read (main/self-check.js reports it)
let mine = null; // another program held the file at start: what was changed since, until it can be read

const parse = (text) => {
  const saved = JSON.parse(text.replace(/^\uFEFF/, '')); // some editors add a BOM
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Not a settings object');
  return saved;
};
// '{}' when there is no file yet. One that an antivirus or a backup holds is tried again for a second.
function read() {
  for (let i = 0; ; i++) {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return '{}';
      if (i === 10) return null;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

// Missing fields read as defaults. A damaged file is kept as settings.json.bak and the app starts fresh. One that cannot be
// read now is never written over: flush() takes what is in it first.
function get() {
  if (!data) {
    const text = read();
    let saved = {};
    if (text == null) mine = {};
    else
      try {
        saved = parse(text);
      } catch {
        broken = true;
        try {
          fs.copyFileSync(file, `${file}.bak`);
        } catch {}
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
  if (mine) Object.assign(mine, patch);
  clearTimeout(timer);
  timer = setTimeout(flush, 300);
  return data;
}

// The file can be read again: what is in it, with what was changed since (nothing that is only empty: the app starts with
// an empty history and queue).
function rejoin() {
  const saved = parse(fs.readFileSync(file, 'utf8'));
  const changed = Object.fromEntries(Object.entries(mine).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));
  const before = Array.isArray(saved.history) ? saved.history : [];
  data = { ...data, ...saved, ...changed, history: [...data.history, ...before] };
  mine = null;
}

// Written next to it, then swapped in, so a crash or power cut never leaves half a file (the history with it). A
// failed write (disk full, the file held by another program) is tried again.
function flush() {
  clearTimeout(timer);
  timer = null;
  try {
    if (mine) rejoin();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    timer = setTimeout(flush, 5000);
  }
}

app.on('will-quit', () => timer && flush());

module.exports = { get, save, flush, unreadable: () => (get(), broken), held: () => (get(), !!mine) };
