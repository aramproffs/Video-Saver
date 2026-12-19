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
export const INVALID = 'Paste a full link to a video, post, playlist or channel.';

// The first link in a text, without the punctuation after it ("(https://…)." or "https://…!"); a ")" stays
// when it closes a "(" in the link.
export function firstLink(text) {
  let url = text.match(/https?:\/\/\S+/i)?.[0] || '';
  const count = (c) => url.split(c).length - 1;
  while (/[.,;:!?'"’”>\]}]$/.test(url) || (url.endsWith(')') && count('(') < count(')'))) url = url.slice(0, -1);
  return url;
}

// Every usable link in a text, each once, also when they run together (a phone keyboard drops the line breaks). A link
// inside another ("?u=https://…", web.archive.org) and the advert TikTok Lite adds to a copied link are not links of their own.
export function allLinks(text) {
  const links = text.split(/(?<![?&][\w.-]+=|\/web\/\w+\/)(?=https?:\/\/)/i).map(firstLink);
  return [...new Set(links.map((l) => detect(l)?.url).filter((u) => u && !/tiktok\.com\/tiktoklite\b/i.test(u)))];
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
// Pastes the clipboard's link (the Paste button, and Ctrl+V also while the button is Files).
let pasteLink = () => {};
export const paste = () => pasteLink();

// Loads another link in the first bar (app.js: the next of several pasted ones).
let fillLink = () => {};
export const load = (url) => fillLink(url);

// The clipboard's text, '' when there is none. Android's WebView cannot read it itself, so its window.api asks the system.
export const clipboardText = async () => (window.api.readClipboard?.() ?? navigator.clipboard.readText()).catch(() => '');

// Settings > Accessibility: the Files button (a video, picture or sound on this device) in place of Paste.
let files = false;
export function setFilesButton(on) {
  files = on;
  $('paste').textContent = on ? 'Files' : 'Paste';
}

// onIncoming(text): whether another link bar took a link from outside this one (extra-links.js); onClear(): the next
// bar's link when this one is cleared, to take its place ('' for none); onSeveral(text): the first of several links, whose
// others go to the other bars ('' for a single link); onSame(): the link filled in is the one loaded already.
export function init({ onChange, onSubmit, onIncoming, onClear, onSeveral, onSame }) {
  let timer;
  let lastUrl = null;
  let picked = false; // a file from the Files button is loaded: the field shows its name, read-only until cleared

  // Valid links load after a short pause; errors wait for blur, paste or Enter so typing is not interrupted.
  const check = ({ now = false, showError = false } = {}) => {
    if (picked) return;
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
  const unpick = () => (picked = input.readOnly = false);
  const fill = (text) => {
    unpick();
    const before = lastUrl;
    input.value = (onSeveral(text) || firstLink(text) || text).trim();
    check({ now: true, showError: true });
    if (lastUrl && lastUrl === before) onSame();
    if (touch) input.blur();
    else input.focus();
  };

  fillLink = fill;

  const incoming = (text) => onIncoming(text) || fill(text);

  // Links from outside the page (Android share sheet): one that arrived before start-up waits in
  // window.pendingLink; later ones come as a "shared-link" event.
  if (window.pendingLink) fill(window.pendingLink);
  window.pendingLink = null;
  window.addEventListener('shared-link', (e) => !input.disabled && incoming(e.detail));

  clearLink = () => {
    const next = onClear();
    if (next) return fill(next);
    unpick();
    input.value = '';
    check({ now: true });
    input.focus();
  };
  clearButton.addEventListener('click', clearLink);

  input.addEventListener('input', () => (onSeveral(input.value) ? fill(input.value) : check())); // several: a phone keyboard's paste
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
  // Files: the picked file loads as its file: link (platform 'file'); a cancel keeps what is shown. Android copies
  // the file first, so the button waits.
  const pickFile = async () => {
    const button = $('paste');
    button.disabled = true;
    const f = await window.api.pickFile().catch(() => null);
    button.disabled = input.disabled;
    loadFile(f);
  };
  const loadFile = (f) => {
    if (!f) return;
    clearTimeout(timer);
    timer = null;
    picked = input.readOnly = true;
    input.value = f.name;
    clearButton.hidden = false;
    badge.hidden = false;
    badge.textContent = 'File';
    setError('');
    lastUrl = f.url;
    onChange({ url: f.url, platform: 'file', name: 'File' });
  };

  // Nothing to paste keeps the current link. The Paste button pastes into this bar, Ctrl+V into the next free one.
  const pasteWith = async (use) => {
    const text = await clipboardText();
    if (text.trim()) use(text);
    else input.focus();
  };
  pasteLink = () => pasteWith(incoming);
  $('paste').addEventListener('click', () => (files ? pickFile() : pasteWith(fill)));

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    section.classList.add('is-drop');
  });
  window.addEventListener('dragleave', (e) => !e.relatedTarget && section.classList.remove('is-drop'));
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    section.classList.remove('is-drop');
    // Read now: the drop's data is gone after an await.
    const list = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const link = list.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#'));
    // A file from the computer (desktop) loads as if picked with Files, whichever button is shown; an image dragged
    // from a web page has no path there, so its link is used as before.
    const file = e.dataTransfer.files[0] && window.api.dropFile?.(e.dataTransfer.files[0]).catch(() => null);
    const dropped = file && (await file);
    if (input.disabled) return;
    if (dropped) loadFile(dropped);
    else if (link) incoming(link);
  });
}
