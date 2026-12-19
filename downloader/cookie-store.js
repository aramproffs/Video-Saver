// Where the sign-in cookies live on desktop: userData/cookies.txt (Android swaps in mobile/web/cookie-store.js).
const fs = require('fs');
const path_ = require('path');
const bin = require('./binaries');

const read = () => (fs.existsSync(bin.cookies) ? fs.readFileSync(bin.cookies, 'utf8') : '');
const write = (text) => fs.writeFileSync(bin.cookies, text);
const remove = () => fs.rmSync(bin.cookies, { force: true });
const path = () => (fs.existsSync(bin.cookies) ? bin.cookies : '');

// Each yt-dlp run reads a copy of its own (it rewrites the file on exit), removed after the run.
let runs = 0;
// Copies left by runs the app was closed in: they hold the sign-in, so they go at the next start.
try {
  const dir = path_.dirname(bin.cookies);
  for (const name of fs.readdirSync(dir)) if (/^cookies\.txt\.(run\d+|import)$/.test(name)) fs.rmSync(path_.join(dir, name), { force: true });
} catch {}
function runCopy() {
  if (!path()) return '';
  const copy = `${bin.cookies}.run${++runs}`;
  fs.copyFileSync(bin.cookies, copy);
  return copy;
}
const dropCopy = (copy) => {
  try {
    fs.rmSync(copy, { force: true });
  } catch {} // held by an antivirus: removed at the next start, and the download still ends
};

module.exports = { read, write, remove, path, runCopy, dropCopy };
