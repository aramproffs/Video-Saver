const fs = require('fs');
const path = require('path');

// Elsewhere than on Windows a name holds 255 bytes, not characters (an Arabic letter is 2, a Japanese one 3, an emoji
// 4): room is left for " (1)", the extension and yt-dlp's ".part" endings.
const MAX_BYTES = process.platform === 'win32' ? Infinity : 200;
// Windows: ffmpeg and yt-dlp write no path over 260 characters, so a long name is cut shorter in a deep folder. Room is left for
// the endings of the files made on the way.
const LONGEST = process.platform === 'win32' ? 222 : Infinity;

// Whether nothing of a text can be seen: empty, spaces, or only signs without a shape of their own (U+3164, U+2800, U+200B...).
const blank = (text) => !/[^\s\p{Cc}\p{Cf}\p{Mn}\u115f\u1160\u2800\u3164\uffa0]/u.test(text || '');

// Windows rules are the strictest, so they apply on every OS. Cut to `max` characters without splitting an
// emoji, then without a trailing dot or space (Explorer cannot open such names). No dot in front: that hides a file on
// Android and the Mac. A line break is a space. '' for a name nobody could see.
function sanitize(name, max = 150) {
  let s = name.replace(/[\t-\r]+/g, ' ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s{2,}/g, ' ').replace(/^[.\s]+/, '').slice(0, max).replace(/[\uD800-\uDBFF]$/, ''); // "A || B" -> "A B"
  while (Buffer.byteLength(s) > MAX_BYTES) s = s.slice(0, -1).replace(/[\uD800-\uDBFF]$/, '');
  s = s.replace(/[.\s]+$/, '');
  if (blank(s)) return '';
  return s.replace(/^(con|prn|aux|nul|(?:com|lpt)[\d¹²³])(?=\s*(\.|$))/i, '$1_'); // names of devices, also with an ending
}

// A part of a longer name: sanitized, and short in characters (and, elsewhere than on Windows, in bytes).
function fit(text, chars, bytes) {
  let s = sanitize(text || '', chars);
  while (process.platform !== 'win32' && Buffer.byteLength(s) > bytes) s = sanitize(s, s.length - 1);
  return s;
}

// Names of the downloads that run now (jobs.js): one that starts next to them, before they have written anything, takes
// another name. hold() returns what lets go of it.
const running = new Set();
const keyOf = (dir, name) => path.join(dir, name).toLowerCase();
function hold(dir, name) {
  const key = keyOf(dir, name);
  running.add(key);
  return () => running.delete(key);
}

// "name", then "name (1)", "name (2)" ... until no file with that name exists (no ext: a folder)
// and no unfinished download's partial files use it (yt-dlp would continue those). anyExt: no file of any extension
// may use it, for an MP3 whose source is downloaded under its name first (yt-dlp would take an earlier video of that
// name for it, then delete that video); or the endings (a RegExp) that count besides ext, for a video, which yt-dlp may
// save as a WebM first.
function free(dir, base, ext, anyExt = false) {
  let names = [];
  try {
    names = fs.readdirSync(dir).map((f) => f.toLowerCase()); // "clip" and "Clip" are one file on Windows and the Mac
  } catch {}
  const other = (f, low) => (anyExt instanceof RegExp ? anyExt.test(f.slice(low.length + 1)) : anyExt); // low: in small letters, which may be more of them ("İ")
  const taken = (n) => running.has(keyOf(dir, n)) || fs.existsSync(path.join(dir, ext ? `${n}.${ext}` : n)) || names.some((f) => f.startsWith(`${n.toLowerCase()}.`) && (other(f, n.toLowerCase()) || /\.(part|ytdl)$|\.part-frag\d+/.test(f)));
  let name = base;
  for (let i = 1; taken(name); i++) name = `${base} (${i})`;
  return name;
}

// A name without the ending its file gets anyway: typed along ("My film.mp4"), or part of a video's title ("IMG_1234.MP4").
const bare = (name, ext) => (ext && name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? sanitize(name.slice(0, -ext.length - 1)) || name : name);

// A name short enough for its folder. more: how many characters come after it (" - part 2").
function short(dir, name, more = 0) {
  const room = Math.max(30, LONGEST - dir.length) - more;
  return name.length > room ? sanitize(name, room) || name : name;
}

// free() for a new file: without that ending, and short enough for its folder.
const unique = (dir, base, ext, anyExt) => free(dir, short(dir, bare(base, ext)), ext, anyExt);

// Whether a resumed download may keep its name (base): no other file got it meanwhile. own: the names of the files it made itself.
const keepsName = (dir, { base, own }, ext) => !!base && (!!own?.includes(`${base}.${ext}`) || !fs.existsSync(path.join(dir, `${base}.${ext}`)));

// The name inside a yt-dlp output template, as it is: yt-dlp would fill in "%", replace "$NAME" by an environment
// variable and a "~" in front by the user's folder (a missing field's default text is used unchanged).
const literal = (name) => name.replace(/%/g, '%%').replace(/^~|\$/g, (c) => `%(media_saver|${c})s`);

module.exports = { sanitize, fit, short, free, unique, bare, keepsName, literal, hold, blank };
