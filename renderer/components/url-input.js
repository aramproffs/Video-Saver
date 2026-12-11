import { $, h } from '../lib/dom.js';

const input = $('url');
const badge = $('badge');
const msg = $('url-msg');
const section = $('url-section');
const clearButton = $('url-clear');

const HOSTS = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube', 'YouTube'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'TikTok'],
];
// Every other site goes to yt-dlp as it is (platform 'other'); the badge names these, else shows the domain.
const NAMES = { 'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'rumble.com': 'Rumble', 'odysee.com': 'Odysee', 'soundcloud.com': 'SoundCloud', 'audiomack.com': 'Audiomack' };
const INVALID = 'Paste a full link to a video, post, playlist or channel.';

// The first link in a text, without the punctuation after it ("(https://…)." or "https://…!"); a ")" stays
// when it closes a "(" in the link.
function firstLink(text) {
  let url = text.match(/https?:\/\/\S+/i)?.[0] || '';
  const count = (c) => url.split(c).length - 1;
  while (/[.,;:!?'"’”>\]}]$/.test(url) || (url.endsWith(')') && count('(') < count(')'))) url = url.slice(0, -1);
  return url;
}

// Returns null for empty input, { error } for a bad link, or { url, platform, name }.
export function detect(text) {
  const raw = text.trim();
  if (!raw) return null;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: true };
  }
  const host = u.hostname.toLowerCase();
  const hit = HOSTS.find(([re]) => re.test(host));
  if (hit) return u.pathname.length > 1 ? { url: u.href, platform: hit[1], name: hit[2] } : { error: true };
  // Another site: a real domain with something after it (a bare home page holds no video).
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || (u.pathname.length < 2 && !u.search)) return { error: true };
  const domain = host.replace(/^(www|m|mobile|on)\./, '');
  const known = Object.keys(NAMES).find((d) => domain === d || domain.endsWith(`.${d}`));
  return { url: u.href, platform: 'other', name: known ? NAMES[known] : domain };
}

// `update`: offered instead of a plain retry when an engine update may fix the error.
export function setError(text, retry, update) {
  input.setAttribute('aria-invalid', String(!!text));
  msg.replaceChildren();
  if (!text) return;
  msg.append(h('span', { textContent: text }));
  if (update) msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Update engine and retry', onclick: update }));
  else if (retry) msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Try again', onclick: retry }));
}

export function setDisabled(disabled) {
  input.disabled = disabled;
  $('paste').disabled = disabled;
  clearButton.disabled = disabled;
}

// Empties the field for the next link (the "x", Esc, a finished download's "New link").
let clearLink = () => {};
export const clear = () => clearLink();

export function init({ onChange, onSubmit }) {
  let timer;
  let lastUrl = null;

  // Valid links load after a short pause; errors wait for blur, paste or Enter so typing is not interrupted.
  const check = ({ now = false, showError = false } = {}) => {
    clearButton.hidden = !input.value;
    const d = detect(input.value);
    badge.hidden = !d?.platform;
    badge.textContent = d?.name || '';
    if (d?.error) {
      clearTimeout(timer);
      timer = null;
      if (showError) setError(INVALID);
      lastUrl = null;
      return onChange(null);
    }
    if (!d) setError('');
    const url = d?.url || null;
    // Same link: nothing to do, unless a pending load should happen now.
    if (url === lastUrl && !(now && timer)) return;
    clearTimeout(timer);
    timer = null;
    lastUrl = url;
    if (!d) return onChange(null);
    setError('');
    if (now) onChange(d);
    else timer = setTimeout(() => ((timer = null), onChange(d)), 400);
  };

  // Share text often wraps the link in other words, so keep only the first URL.
  // On a phone the field lets go of focus, so no keyboard opens over the options that load (a link
  // shared from another app, the Paste button, a paste); on desktop it keeps focus (Enter downloads).
  const touch = document.documentElement.dataset.platform === 'android';
  const fill = (text) => {
    input.value = (firstLink(text) || text).trim();
    check({ now: true, showError: true });
    if (touch) input.blur();
    else input.focus();
  };

  // Links from outside the page (Android share sheet): one that arrived before start-up waits in
  // window.pendingLink; later ones come as a "shared-link" event.
  if (window.pendingLink) fill(window.pendingLink);
  window.pendingLink = null;
  window.addEventListener('shared-link', (e) => !input.disabled && fill(e.detail));

  clearLink = () => {
    input.value = '';
    check({ now: true });
    input.focus();
  };
  clearButton.addEventListener('click', clearLink);

  input.addEventListener('input', () => check());
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    fill(e.clipboardData.getData('text'));
  });
  input.addEventListener('blur', () => check({ now: true, showError: true }));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value && !touch) {
      e.preventDefault();
      return clearLink();
    }
    if (e.key !== 'Enter') return;
    check({ now: true, showError: true });
    onSubmit();
  });
  // Android's WebView cannot read the clipboard itself, so its window.api asks the system.
  // Nothing to paste keeps the current link.
  $('paste').addEventListener('click', async () => {
    const text = await (window.api.readClipboard?.() ?? navigator.clipboard.readText()).catch(() => '');
    if (text.trim()) fill(text);
    else input.focus();
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    section.classList.add('is-drop');
  });
  window.addEventListener('dragleave', (e) => !e.relatedTarget && section.classList.remove('is-drop'));
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    section.classList.remove('is-drop');
    const list = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const link = list.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#'));
    if (link && !input.disabled) fill(link);
  });
}
