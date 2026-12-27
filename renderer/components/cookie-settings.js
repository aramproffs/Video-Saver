import { $, h, icons, helpTip } from '../lib/dom.js';

const status = $('cookie-status');
const msg = $('cookie-msg');
const file = $('cookie-file');
const fileButton = $('cookie-file-btn');
const browser = $('cookie-browser');
const sites = $('cookie-sites');
const siteMsg = $('site-msg');
const siteForm = $('site-form');
const siteInput = $('site-input');
const actions = $('cookie-actions');
const confirm = $('cookie-confirm');
const buttons = [$('cookie-import'), fileButton, $('cookie-clear')];
let waiting = ''; // the site whose sign-in window is open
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

// Every site one can sign in to, with Sign in or Sign out; one the user added can be removed. What is saved in all is said
// under the list.
const WORDS = { in: 'Signed in', some: 'Cookies saved, not signed in', '': 'Not signed in' };
function siteRow({ site, name, own, on }) {
  const button = (label, what, onclick, style = 'ghost') => h('button', { className: `btn btn-${style}`, type: 'button', textContent: label, ariaLabel: `${what}: ${name}`, disabled: !!waiting, onclick });
  const out = (forget) => async () => {
    siteMsg.textContent = '';
    draw(await window.api.signOut(site, forget));
    sites.querySelector(`[data-site="${CSS.escape(site)}"] button`)?.focus();
  };
  const state = waiting === site ? 'Sign in in the window that opened' : WORDS[on];
  return h(
    'li',
    {},
    h('span', { className: 'site-text' }, h('span', { className: 'site-name', textContent: name }), h('span', { className: `site-state${on === 'in' ? ' is-in' : ''}`, textContent: state })),
    ...(own && !on ? [button('Remove', 'Remove', out(true))] : []),
    on === 'in' ? button('Sign out', 'Sign out', out(false)) : button('Sign in', 'Sign in', () => signIn(site), 'secondary')
  );
}
function draw(s) {
  sites.replaceChildren(...s.list.map(siteRow));
  [...sites.children].forEach((li, i) => (li.dataset.site = s.list[i].site));
  tell(s);
}

// The site's own page opens in a window; its cookies are taken once someone has signed in there.
async function signIn(site) {
  waiting = site;
  siteMsg.textContent = '';
  await showState();
  const r = await window.api.signIn(site).catch(() => null);
  waiting = '';
  await showState();
  sites.querySelector(`[data-site="${CSS.escape(site)}"] button:last-child`)?.focus({ preventScroll: true });
  if (!r?.saved) return void (siteMsg.textContent = r?.error || 'The window was closed before anyone signed in, so nothing was saved.');
  const run = onSaved;
  onSaved = null;
  run?.();
}

const showState = async () => draw(await window.api.cookieState());
function tell(s) {
  const saved = s.count > 0;
  const names = s.sites.length > 1 ? `${s.sites.slice(0, -1).join(', ')} and ${s.sites.at(-1)}` : s.sites[0];
  status.replaceChildren(saved ? `Cookies saved for ${names}.` : '');
  status.parentElement.hidden = !saved;
  if (saved) status.insertAdjacentHTML('afterbegin', icons.check);
  status.classList.toggle('is-saved', saved);
  actions.hidden = !saved || !confirm.hidden;
}

// One action at a time: its button spins and the others wait; an error shows under the status.
async function act(button, working, call) {
  msg.textContent = '';
  status.textContent = working;
  status.parentElement.hidden = false;
  status.classList.remove('is-saved');
  for (const b of buttons) b.disabled = true;
  button.classList.add('is-loading');
  const r = await call().catch((e) => ({ ok: false, error: e.message }));
  button.classList.remove('is-loading');
  for (const b of buttons) b.disabled = false;
  if (r?.ok === false) msg.textContent = r.error;
  await showState();
  if (r?.ok === false || button === $('cookie-clear')) return;
  const run = onSaved;
  onSaved = null;
  run?.();
}

function closeForm() {
  siteForm.hidden = true;
  $('site-add').hidden = false;
  siteInput.value = '';
}

// Shows this section and focuses its first Sign in.
export async function focusImport(saved) {
  onSaved = saved;
  await showState();
  $('cookie-title').scrollIntoView({ block: 'start' });
  (sites.querySelector('.btn-secondary') || fileButton).focus({ preventScroll: true });
}

// Settings > Sign-in cookies: signing in to a site here, or importing cookies from a browser (desktop) or a cookies.txt
// file; more sites; signing out.
export function init() {
  $('cookie-import').addEventListener('click', (e) => act(e.currentTarget, 'Importing…', () => window.api.importBrowserCookies(browser.value)));
  fileButton.addEventListener('click', () => file.click());
  helpTip($('cookie-file-help-btn')); // "?": the file comes from a computer
  file.addEventListener('change', () => {
    const f = file.files[0];
    file.value = '';
    if (f) act(fileButton, 'Importing…', async () => (f.size > 2e6 ? { ok: false, error: 'This file is too large to be a cookies.txt.' } : window.api.importCookieFile(await f.text())));
  });
  $('site-add').addEventListener('click', () => {
    siteMsg.textContent = '';
    siteForm.hidden = false;
    $('site-add').hidden = true;
    siteInput.focus();
  });
  siteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await window.api.addSite(siteInput.value).catch((err) => ({ ok: false, error: err.message }));
    siteMsg.textContent = r.ok ? '' : r.error;
    if (!r.ok) return siteInput.focus();
    closeForm();
    draw(r.state);
    sites.lastElementChild.querySelector('.btn-secondary')?.focus();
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
    await act($('cookie-clear'), 'Signing out…', window.api.clearCookies);
    sites.querySelector('button')?.focus();
  });
  // Closing Settings drops an unfinished question, a site not added yet and an old error.
  $('settings').addEventListener('toggle', (e) => {
    if (e.newState !== 'closed' || waiting) return;
    onSaved = null;
    if (buttons.some((b) => b.classList.contains('is-loading'))) return;
    confirm.hidden = true;
    msg.textContent = siteMsg.textContent = '';
    closeForm();
    showState();
  });
  showState();
}
