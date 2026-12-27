// Settings > Move to another device: the settings and the history as one JSON file, and reading one back. Shared with
// Android (mobile/web/android-api.js); each side saves and opens the file and keeps the pictures itself. Never in it:
// the PIN, sign-in cookies, Up next and a custom sound (a file of this device).
const settings = require('./settings');
const prefs = require('./prefs');
const fs = require('fs');
const store = require('./history-store');
const lock = require('./history-lock');

const KIND = 'media-saver-backup';
const LOCKED = 'Unlock your history first.';
const NOT_ONE = 'This is not a file exported by Media Saver.';

// thumbs: { <history id>: its picture as a data: URL }.
function make(thumbs) {
  if (lock.isLocked()) throw new Error(LOCKED);
  const { theme, saveDir } = settings.get();
  const { doneCustom, errorCustom, hotkey, ...kept } = prefs.get(); // the shortcut's keys may be taken on the other computer
  for (const k of ['doneSound', 'errorSound']) if (/^(custom|system)$/.test(kept[k])) delete kept[k];
  return JSON.stringify({ kind: KIND, version: 1, date: new Date().toISOString(), theme, ...(process.platform !== 'android' && { saveDir }), prefs: kept, history: store.all().filter((h) => h.status === 'done').map(clean).filter(Boolean), older: store.known().slice(store.all().length), thumbs });
}

// A finished download as the file says it, only what is known and safe: it opens on a click, so nothing but the kinds
// of files the app saves. Its Android address is not kept: on another phone it may be some other file's.
const text = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined);
function clean(h) {
  const file = text(h?.file);
  if (h?.status !== 'done' || !file) return null;
  if (h.format !== 'slideshow' && !/\.(mp4|mp3|jpe?g|png|gif|srt|txt)$/i.test(file)) return null;
  if (h.format === 'slideshow' && fs.existsSync(file) && fs.statSync(file).isDirectory?.() === false) return null; // a folder of images
  const { own, base, ...opts } = h.opts && typeof h.opts === 'object' && !Array.isArray(h.opts) ? h.opts : {};
  const number = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    id: /^[\w-]{1,64}$/.test(h.id) ? h.id : '', status: 'done', file, renamed: text(h.renamed, 300), url: text(h.url), videoId: text(h.videoId), title: text(h.title), dir: text(h.dir),
    format: text(h.format, 20), quality: text(h.quality, 60), platform: text(h.platform, 60), channel: text(h.channel, 200), length: number(h.length) || undefined, music: !!h.music, size: number(h.size), date: number(h.date), opts,
  };
}

// Takes over a file's settings and adds the downloads that are not in the list yet. Resolves { added, saveDir: its save
// folder, thumbs: [[history id, data: URL]] } for the caller.
function read(json) {
  if (lock.isLocked()) throw new Error(LOCKED);
  let data;
  try {
    data = JSON.parse(String(json).replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(NOT_ONE);
  }
  if (data?.kind !== KIND) throw new Error(NOT_ONE);
  if (data.version > 1) throw new Error('This file is from a newer version of Media Saver. Update the app first.');
  for (const [k, v] of Object.entries(data.prefs || {})) {
    try {
      if (!/Custom$|^hotkey$/.test(k)) prefs.set({ [k]: v });
    } catch {} // a setting this version does not have
  }
  if (['system', 'light', 'dark', 'dark-blue'].includes(data.theme)) settings.save({ theme: data.theme });
  const list = (Array.isArray(data.history) ? data.history : []).map(clean).filter(Boolean);
  const added = store.merge(list, Array.isArray(data.older) ? data.older.map(clean).filter(Boolean) : []);
  const picture = (url) => typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(url);
  const thumbs = added.flatMap(([was, id]) => (picture(data.thumbs?.[was]) ? [[id, data.thumbs[was]]] : []));
  return { added: added.length, saveDir: text(data.saveDir), thumbs };
}

const fileName = () => `Media Saver backup ${new Date().toLocaleDateString('sv')}.json`; // 2026-12-22

module.exports = { make, read, fileName };
