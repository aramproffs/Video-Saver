// Where the sign-in cookies live on desktop: userData/cookies.txt (Android swaps in mobile/web/cookie-store.js).
const fs = require('fs');
const bin = require('./binaries');

const read = () => (fs.existsSync(bin.cookies) ? fs.readFileSync(bin.cookies, 'utf8') : '');
const write = (text) => fs.writeFileSync(bin.cookies, text);
const remove = () => fs.rmSync(bin.cookies, { force: true });
const path = () => (fs.existsSync(bin.cookies) ? bin.cookies : '');

// Each yt-dlp run reads a copy of its own (it rewrites the file on exit), removed after the run.
let runs = 0;
function runCopy() {
  if (!path()) return '';
  const copy = `${bin.cookies}.run${++runs}`;
  fs.copyFileSync(bin.cookies, copy);
  return copy;
}
const dropCopy = (copy) => fs.rmSync(copy, { force: true });

module.exports = { read, write, remove, path, runCopy, dropCopy };
