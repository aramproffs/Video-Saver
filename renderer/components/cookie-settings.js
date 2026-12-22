import { $, icons, helpTip } from '../lib/dom.js';

const status = $('cookie-status');
const msg = $('cookie-msg');
const file = $('cookie-file');
const fileButton = $('cookie-file-btn');
const browser = $('cookie-browser');
const importBox = $('cookie-import-box');
const actions = $('cookie-actions');
const confirm = $('cookie-confirm');
const buttons = [$('cookie-import'), fileButton, $('cookie-replace'), $('cookie-clear')];
let replacing = false;
let onSaved = null; // "Add cookies" at an error: what runs once cookies are saved (add-cookies.js)

// The "?" by Import from file: on a phone it says the file comes from a computer; on a computer, how to make it there.
if (document.documentElement.dataset.platform !== 'android') {
  $('cookie-file-help').textContent = 'A cookies.txt file is made on a computer like this one: sign in to the site in your browser, then export the file with a cookies.txt browser extension and import it here. Use it when Import from browser does not work. The same file also works in the Android app.';
}

// On Windows, Chrome and Edge protect their cookies (the import says so when it fails), so they are not offered.
if (/Windows/.test(navigator.userAgent)) {
  for (const o of browser.options) {
    if (o.value !== 'chrome' && o.value !== 'edge') continue;
    o.disabled = true;
    o.textContent += ' (not supported on Windows)';
  }
}

// What is saved comes first; once cookies are saved, the import controls wait behind "Replace".
async function showState() {
  const s = await window.api.cookieState();
  const saved = s.count > 0;
  const sites = s.sites.length > 1 ? `${s.sites.slice(0, -1).join(', ')} and ${s.sites.at(-1)}` : s.sites[0];
  status.replaceChildren(saved ? `Cookies saved for ${sites}.` : 'No cookies saved.');
  if (saved) status.insertAdjacentHTML('afterbegin', icons.check);
  status.classList.toggle('is-saved', saved);
  actions.hidden = !saved || !confirm.hidden;
  $('cookie-replace').hidden = replacing;
  importBox.hidden = saved && !replacing;
}

// One action at a time: its button spins and the others wait; an error shows under the status.
async function act(button, working, call) {
  msg.textContent = '';
  status.textContent = working;
  status.classList.remove('is-saved');
  for (const b of buttons) b.disabled = true;
  button.classList.add('is-loading');
  const r = await call().catch((e) => ({ ok: false, error: e.message }));
  button.classList.remove('is-loading');
  for (const b of buttons) b.disabled = false;
  if (r?.ok === false) msg.textContent = r.error;
  else replacing = false;
  await showState();
  if (r?.ok === false || button === $('cookie-clear')) return;
  const run = onSaved;
  onSaved = null;
  run?.();
}

const firstImport = () => (browser.offsetParent ? browser : fileButton);

// Shows this section's import controls (also when older cookies are saved) and focuses the first one.
export async function focusImport(saved) {
  onSaved = saved;
  replacing = true;
  await showState();
  $('cookie-title').scrollIntoView({ block: 'start' });
  firstImport().focus({ preventScroll: true });
}

// Settings > Sign-in cookies: import from a browser (desktop) or a cookies.txt file; replace or clear them.
export function init() {
  $('cookie-import').addEventListener('click', (e) => act(e.currentTarget, 'Importing…', () => window.api.importBrowserCookies(browser.value)));
  fileButton.addEventListener('click', () => file.click());
  helpTip($('cookie-file-help-btn')); // "?": the file comes from a computer
  file.addEventListener('change', () => {
    const f = file.files[0];
    file.value = '';
    if (f) act(fileButton, 'Importing…', async () => (f.size > 2e6 ? { ok: false, error: 'This file is too large to be a cookies.txt.' } : window.api.importCookieFile(await f.text())));
  });
  $('cookie-replace').addEventListener('click', async () => {
    replacing = true;
    await showState();
    firstImport().focus();
  });
  // Clearing asks right here: a dialog would close the Settings panel.
  $('cookie-clear').addEventListener('click', () => {
    actions.hidden = true;
    confirm.hidden = false;
    $('cookie-clear-no').focus();
  });
  $('cookie-clear-no').addEventListener('click', () => {
    confirm.hidden = true;
    actions.hidden = false;
    $('cookie-clear').focus();
  });
  $('cookie-clear-yes').addEventListener('click', async () => {
    confirm.hidden = true;
    await act($('cookie-clear'), 'Clearing…', window.api.clearCookies);
    firstImport().focus();
  });
  // Closing Settings drops an unfinished Replace or Clear and an old error.
  $('settings').addEventListener('toggle', (e) => {
    if (e.newState !== 'closed') return;
    onSaved = null;
    if (buttons.some((b) => b.classList.contains('is-loading'))) return;
    replacing = false;
    confirm.hidden = true;
    msg.textContent = '';
    showState();
  });
  showState();
}
