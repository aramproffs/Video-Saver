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
// nameStyle: what a file is named after when no name is typed: 'title', 'channel' ("Channel - Title") or 'date' ("2026-12-14 - Title", the day it was posted).
// textSize (desktop): the window's zoom in percent (Settings > Text size).
// listProgress: a list's download shows how far all of it is, not each video by itself.
// mp3Details: MP3s get their creator and a cover picture besides their title (downloader/mp3-tags.js).
// creatorBox: a box for another creator next to an MP3's Title in the form (needs mp3Details); off, videos saved as audio get neither
// a creator nor a cover.
// atOnce: how many videos of a list are saved side by side (main/batch.js).
// autoStart: a pasted link to one video starts with the format and quality used last.
// hotkey (desktop): the keys that open the app with the copied link from anywhere ('' for none), as Electron names them.
// historyView: Recent downloads as a list or as pictures. sameVolume: MP3s at the usual volume (downloader/loudness.js).
// tickNew: a list opens with every video ticked that was not downloaded yet, instead of its first one.
// cropOption: Crop or turn is under More options.
// keepOptions: More options kept for the next links (renderer/components/more-options.js: { <field>: its value }), null before any was set.
// subLook: how subtitles look in the picture and in the player (downloader/burn.js: LOOK), null for the usual look.
// playNext, playerSubs: the player goes on with the next one, and shows the subtitles saved with a video.
// wifiOnly (Android): downloads wait for Wi-Fi (mobile/web/host/network.js).
// musicReset: Remove music's model reloaded every 5 seconds of sound (less memory, slower; music-worker.js); off unless picked.
const DEFAULTS = { notifications: true, sound: true, minimizeToTray: false, saveHistory: true, hideLock: false, wideLayout: true, doneSound: 'default', errorSound: 'default', soundVolume: 70, doneCustom: '', errorCustom: '', engineChannel: 'stable', slideSeconds: 3, imageFormat: 'jpg', format: 'mp4', youtubeQuality: '1080', tiktokQuality: 'hd', otherQuality: '1080', slidesQuality: 'hd', tiktokSlidesQuality: 'hd', tiktokListQuality: 'hd', fileQuality: 'original', thumbQuality: 'normal', filesButton: false, multiLinks: false, musicReset: false, nameStyle: 'title', textSize: 100, listProgress: true, mp3Details: true, creatorBox: false, atOnce: 1, autoStart: false, hotkey: '', historyView: 'list', sameVolume: false, tickNew: false, cropOption: true, keepOptions: null, subLook: null, playNext: false, playerSubs: true, wifiOnly: false };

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
const nameStyle = (v) => ['title', 'channel', 'date'].includes(v);
const textSize = (v) => [100, 110, 125, 150].includes(v);
const atOnce = (v) => [1, 2, 3].includes(v);
const hotkey = (v) => v === '' || (typeof v === 'string' && /^((CommandOrControl|Control|Alt|Shift|Super|Command|Option)\+)*([A-Z0-9]|F([1-9]|1\d|2[0-4])|Space|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right)$/.test(v));
const historyView = (v) => v === 'list' || v === 'pictures';
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const keepOptions = (v) => v === null || (plain(v) && Object.keys(v).length <= 60 && Object.values(v).every((x) => bool(x) || (typeof x === 'string' && x.length <= 400)));
const subLook = (v) => v === null || (plain(v) && JSON.stringify(v).length <= 400);
const VALID = { notifications: bool, sound: bool, minimizeToTray: bool, saveHistory: bool, hideLock: bool, wideLayout: bool, doneSound: choice, errorSound: choice, soundVolume: volume, doneCustom: custom, errorCustom: custom, engineChannel: channel, slideSeconds: seconds, imageFormat: image, format, youtubeQuality, tiktokQuality, otherQuality: youtubeQuality, slidesQuality: tiktokQuality, tiktokSlidesQuality, tiktokListQuality, fileQuality, thumbQuality, filesButton: bool, multiLinks: bool, musicReset: bool, nameStyle, textSize, listProgress: bool, mp3Details: bool, creatorBox: bool, atOnce, autoStart: bool, hotkey, historyView, sameVolume: bool, tickNew: bool, cropOption: bool, keepOptions, subLook, playNext: bool, playerSubs: bool, wifiOnly: bool };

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
