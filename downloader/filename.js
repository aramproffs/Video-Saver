const fs = require('fs');
const path = require('path');

// Windows rules are the strictest, so they apply on every OS.
function sanitize(name) {
  let s = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().replace(/[. ]+$/, '').slice(0, 150);
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s += '_';
  return s;
}

// "name", then "name (1)", "name (2)" ... until no file with that name exists.
function unique(dir, base, ext) {
  let name = base;
  for (let i = 1; fs.existsSync(path.join(dir, `${name}.${ext}`)); i++) name = `${base} (${i})`;
  return name;
}

module.exports = { sanitize, unique };
