const fs = require('fs');
const path = require('path');

// Elsewhere than on Windows a name holds 255 bytes, not characters (an Arabic letter is 2, a Japanese one 3, an emoji
// 4): room is left for " (1)", the extension and yt-dlp's ".part" endings.
const MAX_BYTES = process.platform === 'win32' ? Infinity : 200;

// Windows rules are the strictest, so they apply on every OS. Cut to `max` characters without splitting an
// emoji, then without a trailing dot or space (Explorer cannot open such names). No dot in front: that hides a file on
// Android and the Mac. A line break is a space.
function sanitize(name, max = 150) {
  let s = name.replace(/[\t-\r]+/g, ' ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s{2,}/g, ' ').replace(/^[.\s]+/, '').slice(0, max).replace(/[\uD800-\uDBFF]$/, ''); // "A || B" -> "A B"
  while (Buffer.byteLength(s) > MAX_BYTES) s = s.slice(0, -1).replace(/[\uD800-\uDBFF]$/, '');
  s = s.replace(/[.\s]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s += '_';
  return s;
}

// A part of a longer name: sanitized, and short in characters (and, elsewhere than on Windows, in bytes).
function fit(text, chars, bytes) {
  let s = sanitize(text || '', chars);
  while (process.platform !== 'win32' && Buffer.byteLength(s) > bytes) s = sanitize(s, s.length - 1);
  return s;
}

// "name", then "name (1)", "name (2)" ... until no file with that name exists (no ext: a folder)
// and no unfinished download's partial files use it (yt-dlp would continue those). anyExt: no file of any extension
// may use it, for an MP3 whose source is downloaded under its name first (yt-dlp would take an earlier video of that
// name for it, then delete that video); or the endings (a RegExp) that count besides ext, for a video, which yt-dlp may
// save as a WebM first.
function unique(dir, base, ext, anyExt = false) {
  let names = [];
  try {
    names = fs.readdirSync(dir).map((f) => f.toLowerCase()); // "clip" and "Clip" are one file on Windows and the Mac
  } catch {}
  const other = (f, n) => (anyExt instanceof RegExp ? anyExt.test(f.slice(n.length + 1)) : anyExt);
  const taken = (n) => fs.existsSync(path.join(dir, ext ? `${n}.${ext}` : n)) || names.some((f) => f.startsWith(`${n.toLowerCase()}.`) && (other(f, n) || /\.(part|ytdl)$|\.part-frag\d+/.test(f)));
  let name = base;
  for (let i = 1; taken(name); i++) name = `${base} (${i})`;
  return name;
}

// The name inside a yt-dlp output template, as it is: yt-dlp would fill in "%", replace "$NAME" by an environment
// variable and a "~" in front by the user's folder (a missing field's default text is used unchanged).
const literal = (name) => name.replace(/%/g, '%%').replace(/^~|\$/g, (c) => `%(media_saver|${c})s`);

module.exports = { sanitize, fit, unique, literal };
