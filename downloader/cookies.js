// Sign-in cookies for private stories and private or age-restricted videos: a cookies.txt imported from
// a browser (read by yt-dlp, desktop) or from a cookies.txt file. Only the cookies of the sites in NAMES
// are kept (cookie-store.js holds them). yt-dlp gets the file, TikTok page reads (http.js) a Cookie header.
const fs = require('fs');
const bin = require('./binaries');
const store = require('./cookie-store');

// The sites whose sign-in can matter for a download, by cookie domain.
const NAMES = { 'youtube.com': 'YouTube', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 'x.com': 'X', 'twitter.com': 'X' };
const SITES = new RegExp(`(^|\\.)(${Object.keys(NAMES).join('|').replace(/\./g, '\\.')})$`, 'i');
const siteName = (domain) => NAMES[domain.replace(/^\./, '').toLowerCase().match(SITES)[2]];
const LIST = 'YouTube, TikTok, Instagram, Facebook or X';
const BROWSERS = { firefox: 'Firefox', chrome: 'Chrome', edge: 'Edge', brave: 'Brave', opera: 'Opera', vivaldi: 'Vivaldi', chromium: 'Chromium' };

// Netscape format: domain, subdomains, path, secure, expiry, name, value (HttpOnly lines are prefixed).
const lines = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^#HttpOnly_/, ''))
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t'))
    .filter((f) => f.length >= 7);
const parse = (text) => lines(text).filter((f) => SITES.test(f[0].replace(/^\./, '')));
const live = (f) => !+f[4] || +f[4] > Date.now() / 1000; // expiry 0: a session cookie

const read = () => parse(store.read()).filter(live);

// What Settings shows: how many cookies, for which sites.
function state() {
  const rows = read();
  return { count: rows.length, sites: [...new Set(rows.map((f) => siteName(f[0])))] };
}

// Keeps the file's unexpired cookies of those sites; anything else fails with what to do instead.
function save(text) {
  if (!lines(text).length) throw new Error('This is not a cookies.txt file. Export the cookies in Netscape format (cookies.txt), then import that file.');
  const rows = parse(text);
  if (!rows.length) throw new Error(`No ${LIST} cookies found. Sign in on one of these sites, then import again.`);
  const kept = rows.filter(live);
  if (!kept.length) throw new Error('These cookies have expired. Sign in again, then export and import new ones.');
  store.write(`# Netscape HTTP Cookie File\n${kept.map((f) => f.join('\t')).join('\n')}\n`);
  return state();
}

// Desktop: yt-dlp writes a browser's cookies to --cookies even when it then stops for want of a link.
// That file holds every site's cookies, so it is deleted at once.
async function importBrowser(browser) {
  const name = BROWSERS[browser];
  if (!name) throw new Error('Choose a browser.');
  const tmp = `${bin.cookies}.import`;
  fs.rmSync(tmp, { force: true });
  const r = await bin.call(['--cookies-from-browser', browser, '--cookies', tmp]);
  const text = fs.existsSync(tmp) ? fs.readFileSync(tmp, 'utf8') : '';
  fs.rmSync(tmp, { force: true });
  if (parse(text).length) return save(text);
  if (/could not find .* cookies database/i.test(r.err)) throw new Error(`${name} was not found on this computer.`);
  if (/decrypt|app.bound|could not copy|permission denied/i.test(r.err)) throw new Error(`${name} protects its cookies, so they cannot be read (on Windows, Chrome and Edge do). Use Firefox, or export a cookies.txt file with a browser extension.`);
  throw new Error(`No ${LIST} cookies found in ${name}. Sign in there first, then import again.`);
}

function clear() {
  store.remove();
  return state();
}

const exists = () => !!store.path();

// yt-dlp rewrites its --cookies file when it exits, so each run gets the store's copy (none when no cookies
// are saved) and gives it back with done(): the saved cookies stay as imported, and a Clear or Replace
// made meanwhile sticks.
function forRun() {
  const file = store.runCopy();
  return { args: file ? ['--cookies', file] : [], done: () => file && store.dropCopy(file) };
}

// The Cookie header for a request to `url` (only cookies of that site, not expired). One with other characters than a
// header can hold is left out: the request would fail.
function header(url) {
  const host = new URL(url).hostname;
  return read()
    .filter((f) => {
      const d = f[0].replace(/^\./, '');
      return host === d || host.endsWith(`.${d}`);
    })
    .map((f) => `${f[5]}=${f[6]}`)
    .filter((c) => /^[\x20-\x7e]*$/.test(c))
    .join('; ');
}

module.exports = { state, save, importBrowser, clear, forRun, header, exists };
