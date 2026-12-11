const fs = require('fs');
const path = require('path');

// Windows rules are the strictest, so they apply on every OS. Cut to `max` characters without splitting an
// emoji, then without a trailing dot or space (Explorer cannot open such names).
function sanitize(name, max = 150) {
  let s = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, '').replace(/[.\s]+$/, ''); // "A || B" -> "A B"
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s += '_';
  return s;
}

// "name", then "name (1)", "name (2)" ... until no file with that name exists (no ext: a folder)
// and no unfinished download's partial files use it (yt-dlp would continue those).
function unique(dir, base, ext) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {}
  const taken = (n) => fs.existsSync(path.join(dir, ext ? `${n}.${ext}` : n)) || names.some((f) => f.startsWith(`${n}.`) && /\.(part|ytdl)/.test(f));
  let name = base;
  for (let i = 1; taken(name); i++) name = `${base} (${i})`;
  return name;
}

module.exports = { sanitize, unique };
