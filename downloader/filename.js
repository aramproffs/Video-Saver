const fs = require('fs');
const path = require('path');

// Elsewhere than on Windows a name holds 255 bytes, not characters (an Arabic letter is 2, a Japanese one 3, an emoji
// 4): room is left for " (1)", the extension and yt-dlp's ".part" endings.
const MAX_BYTES = process.platform === 'win32' ? Infinity : 200;

// Windows rules are the strictest, so they apply on every OS. Cut to `max` characters without splitting an
// emoji, then without a trailing dot or space (Explorer cannot open such names). No dot in front: that hides a file on
// Android and the Mac.
function sanitize(name, max = 150) {
  let s = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s{2,}/g, ' ').replace(/^[.\s]+/, '').slice(0, max).replace(/[\uD800-\uDBFF]$/, ''); // "A || B" -> "A B"
  while (Buffer.byteLength(s) > MAX_BYTES) s = s.slice(0, -1).replace(/[\uD800-\uDBFF]$/, '');
  s = s.replace(/[.\s]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s += '_';
  return s;
}

// "name", then "name (1)", "name (2)" ... until no file with that name exists (no ext: a folder)
// and no unfinished download's partial files use it (yt-dlp would continue those). anyExt: no file of any extension
// may use it, for an MP3 whose source is downloaded under its name first (yt-dlp would take an earlier video of that
// name for it, then delete that video).
function unique(dir, base, ext, anyExt = false) {
  let names = [];
  try {
    names = fs.readdirSync(dir).map((f) => f.toLowerCase()); // "clip" and "Clip" are one file on Windows and the Mac
  } catch {}
  const taken = (n) => fs.existsSync(path.join(dir, ext ? `${n}.${ext}` : n)) || names.some((f) => f.startsWith(`${n.toLowerCase()}.`) && (anyExt || /\.(part|ytdl)$|\.part-frag\d+/.test(f)));
  let name = base;
  for (let i = 1; taken(name); i++) name = `${base} (${i})`;
  return name;
}

module.exports = { sanitize, unique };
