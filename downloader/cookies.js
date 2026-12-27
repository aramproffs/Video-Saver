// Sign-in cookies for private stories and private or age-restricted videos: a cookies.txt imported from
// a browser (read by yt-dlp, desktop) or from a cookies.txt file, or taken from a sign-in in the app (main/sign-in.js,
// Android's SignInActivity.kt). Only the cookies of the sites in NAMES and of those the user added are kept
// (cookie-store.js holds them; the added sites are named in the file's "# Sites:" line). yt-dlp gets the file, TikTok page reads (http.js) a Cookie header.
const fs = require('fs');
const bin = require('./binaries');
const store = require('./cookie-store');

// The sites whose sign-in can matter for a download, by cookie domain.
const NAMES = { 'youtube.com': 'YouTube', 'tiktok.com': 'TikTok', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 'x.com': 'X', 'twitter.com': 'X' };
// Where one signs in to each of them; an added site opens at its front page.
const PAGES = {
  'youtube.com': 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F',
  'tiktok.com': 'https://www.tiktok.com/login',
  'instagram.com': 'https://www.instagram.com/accounts/login/',
  'facebook.com': 'https://www.facebook.com/login',
  'x.com': 'https://x.com/i/flow/login',
};
const pageOf = (site) => PAGES[site] || `https://${site}/`;
// The cookie each of them sets once someone has signed in.
const SIGNED_IN = { 'youtube.com': /^(LOGIN_INFO|SAPISID|__Secure-[13]PSID)$/, 'tiktok.com': /^sessionid(_ss)?$/, 'instagram.com': /^sessionid$/, 'facebook.com': /^c_user$/, 'x.com': /^auth_token$/ };
const LIST = 'YouTube, TikTok, Instagram, Facebook or X';
const added = () => (store.read().match(/^# Sites: (.*)$/m)?.[1] || '').split(',').map((s) => s.trim()).filter(Boolean);
const known = () => [...Object.keys(NAMES), ...added()];
// The site a cookie's domain belongs to ('x.com' also for twitter.com), '' for one that is not kept. sites: known(), for many at
// once (it reads the file).
function siteOf(domain, sites = known()) {
  const d = domain.replace(/^\./, '').toLowerCase();
  const site = sites.find((s) => d === s || d.endsWith(`.${s}`)) || '';
  return site === 'twitter.com' ? 'x.com' : site;
}
const siteName = (domain, sites) => ((site) => NAMES[site] || site)(siteOf(domain, sites));
const BROWSERS = { firefox: 'Firefox', chrome: 'Chrome', edge: 'Edge', brave: 'Brave', opera: 'Opera', vivaldi: 'Vivaldi', chromium: 'Chromium' };

// Netscape format: domain, subdomains, path, secure, expiry, name, value (HttpOnly lines are prefixed).
const lines = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^#HttpOnly_/, ''))
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t'))
    .filter((f) => f.length >= 7);
const parse = (text) => {
  const sites = known();
  return lines(text).filter((f) => siteOf(f[0], sites));
};
const live = (f) => !+f[4] || +f[4] > Date.now() / 1000; // expiry 0: a session cookie

const read = () => parse(store.read()).filter(live);

// What Settings shows: how many cookies, for which sites, and every site one can sign in to: { site, name, own: added by
// the user, on: 'in' (signed in), 'some' (cookies of a visitor, from a browser) or '' }.
function state() {
  const sites = known();
  const rows = read();
  const list = [...new Set([...Object.keys(NAMES).filter((s) => s !== 'twitter.com'), ...added()])].map((site) => {
    const its = rows.filter((f) => siteOf(f[0], sites) === site);
    return { site, name: NAMES[site] || site, own: !NAMES[site], on: !its.length ? '' : !SIGNED_IN[site] || its.some((f) => SIGNED_IN[site].test(f[5]) && !/twitter\.com$/i.test(f[0])) ? 'in' : 'some' }; // X is read at x.com: its old address's cookies do not go there
  });
  return { count: rows.length, sites: [...new Set(rows.map((f) => siteName(f[0], sites)))], list };
}

function put(rows, sites = added()) {
  if (!rows.length && !sites.length) return store.remove();
  store.write(`# Netscape HTTP Cookie File\n${sites.length ? `# Sites: ${sites.join(', ')}\n` : ''}${rows.map((f) => f.join('\t')).join('\n')}\n`);
}

// Another site to sign in to: its address as typed or copied ("https://www.vimeo.com/watch" is vimeo.com).
function addSite(text) {
  let host = '';
  try {
    host = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`).hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  } catch {}
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) throw new Error('Type the address of a site, such as website.com.');
  if (siteOf(host)) throw new Error('This site is in the list already.');
  put(read(), [...added(), host]);
  return state();
}

// Signs out of a site: its cookies go. forget: also the site itself, when the user added it.
function dropSite(site, forget = false) {
  const sites = known();
  const rest = read().filter((f) => siteOf(f[0], sites) !== site);
  put(rest, forget ? added().filter((s) => s !== site) : added());
  return state();
}

// The cookies of one site after a sign-in in the app, in place of those it had. cookies: [{ domain, path, secure, expires
// (seconds, 0 for this session), name, value }]. Returns whether someone signed in (for a site the user added: whether there
// were any); a visitor's cookies are not kept.
function saveSite(site, cookies) {
  if (SIGNED_IN[site] && !cookies.some((c) => c.value && isSignedIn(site, c))) return false;
  const sites = known();
  const rows = cookies.filter((c) => siteOf(c.domain, sites) === site && !/[\t\r\n]/.test(c.name + c.value)).map((c) => [c.domain, c.domain.startsWith('.') ? 'TRUE' : 'FALSE', c.path || '/', c.secure ? 'TRUE' : 'FALSE', String(Math.round(c.expires || 0)), c.name, c.value]);
  if (rows.length) put([...read().filter((f) => siteOf(f[0], sites) !== site), ...rows]);
  return rows.length > 0;
}
// Whether a cookie the site has just set says that someone signed in.
const isSignedIn = (site, { name, domain }) => siteOf(domain) === site && !!SIGNED_IN[site]?.test(name);

// Keeps the file's unexpired cookies of those sites; anything else fails with what to do instead.
function save(text) {
  if (!lines(text).length) throw new Error('This is not a cookies.txt file. Export the cookies in Netscape format (cookies.txt), then import that file.');
  const rows = parse(text);
  if (!rows.length) throw new Error(`No ${LIST} cookies found. Sign in on one of these sites, then import again.`);
  const kept = rows.filter(live);
  if (!kept.length) throw new Error('These cookies have expired. Sign in again, then export and import new ones.');
  const all = known();
  const sites = new Set(kept.map((f) => siteOf(f[0], all)));
  put([...read().filter((f) => !sites.has(siteOf(f[0], all))), ...kept]); // the other sites stay signed in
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

// Every site's cookies go; the sites the user added stay in the list.
function clear() {
  put([]);
  return state();
}

const exists = () => read().length > 0;

// yt-dlp rewrites its --cookies file when it exits, so each run gets the store's copy (none when no cookies
// are saved) and gives it back with done(): the saved cookies stay as imported, and a Clear or Replace
// made meanwhile sticks.
function forRun() {
  const file = exists() ? store.runCopy() : '';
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

module.exports = { state, save, importBrowser, clear, forRun, header, exists, addSite, dropSite, saveSite, isSignedIn, pageOf, signedInCookie: (site) => SIGNED_IN[site]?.source || '' };
