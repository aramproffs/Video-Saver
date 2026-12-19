const settings = require('./settings');

// App preferences shown in Settings. Each has a default and a validator; the theme lives apart in settings.js.
// Missing or invalid saved values (older versions) read as the default.
// Sound choices: 'default', 'none', 'custom' (the <kind>Custom file), 'system' (Android channel sound) or 'file:<name in assets/sounds>'.
// The last format (MP4 or MP3; Thumbnail is a one-off) and quality picked are remembered too (otherQuality:
// every site but YouTube and TikTok; slidesQuality: HD or Normal for Instagram and Facebook photo posts;
// tiktokSlidesQuality: TikTok photo posts, also Sharpened; tiktokListQuality: TikTok playlists and profiles, which also offer Sharpened and Sharpened CRF 20; fileQuality:
// Original or sharpened for files on this device; thumbQuality: thumbnails as sent or sharpened). filesButton: the Files button (a file on this device) in place of Paste.
// multiLinks: up to 10 link bars, saved together with the same options.
// wideLayout (desktop): Recent downloads next to the form in a wide window.
// hideLock: no PIN prompt in Recent downloads while the history is locked (it looks empty; unlock in Settings).
// musicReset: Remove music's model reloaded every 5 seconds of sound (less memory, slower; music-worker.js).
const DEFAULTS = { notifications: true, sound: true, minimizeToTray: false, saveHistory: true, hideLock: false, wideLayout: true, doneSound: 'default', errorSound: 'default', soundVolume: 70, doneCustom: '', errorCustom: '', engineChannel: 'stable', slideSeconds: 3, imageFormat: 'jpg', format: 'mp4', youtubeQuality: '1080', tiktokQuality: 'hd', otherQuality: '1080', slidesQuality: 'hd', tiktokSlidesQuality: 'hd', tiktokListQuality: 'hd', fileQuality: 'original', thumbQuality: 'normal', filesButton: false, multiLinks: false, musicReset: true };

const bool = (v) => typeof v === 'boolean';
const choice = (v) => typeof v === 'string' && /^(default|none|custom|system|file:[^/\\]{1,120})$/.test(v);
const custom = (v) => v === '' || (typeof v === 'string' && /^(done|error)-[^/\\]{1,80}$/.test(v));
const volume = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
const channel = (v) => v === 'stable' || v === 'nightly';
const seconds = (v) => Number.isInteger(v) && v >= 1 && v <= 10;
const image = (v) => v === 'jpg' || v === 'png';
const format = (v) => v === 'mp4' || v === 'mp3';
const youtubeQuality = (v) => ['best', '2160', '1440', '1080', '720', '480', '360', '240', '144', 'sharpen', 'sharpen20'].includes(v);
const tiktokQuality = (v) => v === 'hd' || v === 'normal';
const tiktokSlidesQuality = (v) => tiktokQuality(v) || v === 'sharpen';
const tiktokListQuality = (v) => tiktokQuality(v) || v === 'sharpen' || v === 'sharpen20';
const fileQuality = (v) => v === 'original' || v === 'sharpen' || v === 'sharpen20';
const thumbQuality = (v) => v === 'normal' || v === 'sharpen';
const VALID = { notifications: bool, sound: bool, minimizeToTray: bool, saveHistory: bool, hideLock: bool, wideLayout: bool, doneSound: choice, errorSound: choice, soundVolume: volume, doneCustom: custom, errorCustom: custom, engineChannel: channel, slideSeconds: seconds, imageFormat: image, format, youtubeQuality, tiktokQuality, otherQuality: youtubeQuality, slidesQuality: tiktokQuality, tiktokSlidesQuality, tiktokListQuality, fileQuality, thumbQuality, filesButton: bool, multiLinks: bool, musicReset: bool };

function get() {
  const saved = settings.get();
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, VALID[k](saved[k]) ? saved[k] : DEFAULTS[k]]));
}

function set(patch) {
  for (const [k, v] of Object.entries(patch)) if (!VALID[k]?.(v)) throw new Error(`Invalid setting: ${k}`);
  settings.save(patch);
  return get();
}

module.exports = { get, set };
