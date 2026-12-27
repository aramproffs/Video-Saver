import { $, h, icons } from '../lib/dom.js';
import { draggedOut } from '../lib/send-file.js';
import { cookieButton } from './add-cookies.js';
import { showToast } from './toast.js';
import { canReport, copyDetails } from '../lib/failure-details.js';

const input = $('url');
const badge = $('badge');
const msg = $('url-msg');
const clearButton = $('url-clear');

const HOSTS = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube', 'YouTube'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'TikTok'],
];
// Every other site goes to yt-dlp as it is (platform 'other'); the badge names these, else shows the domain.
const NAMES = { 'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'instagram.com': 'Instagram', 'x.com': 'X', 'twitter.com': 'X', 'rumble.com': 'Rumble', 'odysee.com': 'Odysee', 'soundcloud.com': 'SoundCloud', 'audiomack.com': 'Audiomack' };
export const INVALID = 'Paste a full link to a video, post, playlist or channel.';

// The first link in a text, without the punctuation after it ("(https://…)." or "https://…!"); a ")" stays
// when it closes a "(" in the link. Chinese, Japanese and Arabic text may follow it without a space: their punctuation
// ends it, and in the links that hold no such letters (LATIN) so does any letter.
const LATIN = /^https?:\/\/(youtu\.be\/|((www|m|music)\.)?youtube\.com\/(watch|shorts|live|playlist|embed)\b|(vm|vt)\.tiktok\.com\/|(www\.|m\.)?tiktok\.com\/(t\/|@[\w.]*\/(video|photo)\/)|(www\.)?(instagram|twitter|x)\.com\/|fb\.watch\/)/i;
// The marks a chat or note puts around it go too (*bold*, `code`, ~struck~, ||hidden||); "_" may end a link's own code, so only as
// many of those as there are in front. before: the text before this one.
export function firstLink(text, before = '') {
  let url = text.match(/https?:\/\/[^\s<>"，。、！？；：「」『』（）【】《》〈〉،؟؛]+/i)?.[0] || '';
  let lines = (before + text.slice(0, text.indexOf(url))).match(/[*_~|`]*$/)[0].split('_').length - 1;
  if (LATIN.test(url)) url = url.match(/^[\x21-\x7e]+/)[0];
  const count = (c) => url.split(c).length - 1;
  while (/[.,;:!?'’”\]}*`~|]$/.test(url) || (url.endsWith(')') && count('(') < count(')')) || (url.endsWith('_') && lines-- > 0)) url = url.slice(0, -1);
  return url;
}

// Every usable link in a text, each once, also when they run together (a phone keyboard drops the line breaks). A link
// inside another ("?u=https://…", web.archive.org) and the advert TikTok Lite adds to a copied link are not links of their own.
export function allLinks(text) {
  const links = text.split(/(?<![?&][\w.-]+=|\/web\/\w+\/)(?=https?:\/\/)/i).map((part, i, all) => firstLink(part, all[i - 1]));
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
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(host) || (u.pathname.length < 2 && !u.search)) return { error: true };
  const domain = host.replace(/^(www|m|mobile|on)\./, '');
  const known = Object.keys(NAMES).find((d) => domain === d || domain.endsWith(`.${d}`));
  return { url: u.href, platform: 'other', name: known ? NAMES[known] : domain };
}

// `update`: offered instead of a plain retry when an engine update may fix the error.
let failed = false; // the link in the field could not be loaded: filled in again, it is tried again
// report: { error, detail }, for "Copy details".
export function setError(text, retry, update, report) {
  failed = !!text && !!retry;
  input.setAttribute('aria-invalid', String(!!text));
  msg.replaceChildren();
  if (!text) return;
  msg.append(h('span', { textContent: text }), ...cookieButton(text, retry));
  if (update) msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Update engine and retry', onclick: update }));
  else if (retry) msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Try again', onclick: retry }));
  if (canReport(report)) {
    const site = badge.textContent;
    msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Copy details', onclick: () => copyDetails({ ...report, site }) }));
  }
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
// Loads text from outside the page (the tray's Paste link), as a shared link.
let takeText = () => {};
export const receive = (text) => takeText(text);
// Loads a file as if it was picked ({ url, name }): "Trim or edit…" in Recent downloads.
let takeFile = () => {};
export const loadFile = (f) => takeFile(f);
// Several files or more links than there are bars, as one list (own-list.js): { files: [{ url, name }] } or { links: [url] }.
let takeMany = () => {};
export const loadMany = (what) => takeMany(what);
const BARS = 10;
// What a paste, the tray or a dropped text file brings: many links become a list, others go to the bars.
export const siteOf = (url) => detect(url)?.name || '';
// The file dialog, also while the button is Paste (Ctrl+O).
let openFile = () => {};
export const pick = () => openFile();

// Loads another link in the first bar (app.js: the next of several pasted ones).
let fillLink = () => {};
export const load = (url, again) => fillLink(url, again); // again: also when it is the one loaded already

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
// others go to the other bars ('' for a single link, or with one bar); onAll(links): with one bar, "Load all 4" was pressed;
// onSame(): the link filled in is the one loaded already.
export function init({ onChange, onSubmit, onIncoming, onClear, onSeveral, onAll, onSame }) {
  let timer;
  let lastUrl = null;
  let picked = false; // a file from the Files button is loaded: the field shows its name, read-only until cleared

  // Several links pasted while there is one bar: the first loads, and this says so and offers the others.
  let pasted = [];
  const showPasted = (links) => {
    pasted = links.length > 1 ? links : [];
    const box = $('pasted');
    box.hidden = !pasted.length;
    box.firstElementChild.textContent = pasted.length ? `First of ${pasted.length} pasted links.` : '';
    box.lastElementChild.textContent = `Load all ${pasted.length}`;
  };
  $('pasted').lastElementChild.addEventListener('click', () => {
    const links = pasted;
    showPasted([]);
    onAll(links);
  });

  // Valid links load after a short pause; errors wait for blur, paste or Enter so typing is not interrupted.
  const check = ({ now = false, showError = false } = {}) => {
    if (picked) return;
    clearButton.hidden = !input.value;
    const d = detect(input.value);
    if (d?.url !== pasted[0]) showPasted([]); // another link now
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
  const fill = (text, again = false) => {
    const found = allLinks(text);
    if (found.length > BARS) return takeMany({ links: found });
    if (lastUrl && !failed && !found.length && !detect(firstLink(text) || text)?.url) return showToast('There is no link in what you pasted.'); // the loaded one stays
    unpick();
    if (failed || again) lastUrl = null;
    const before = lastUrl;
    const links = found;
    const joined = onSeveral(text);
    input.value = (joined || (links.length > 1 ? links[0] : firstLink(text)) || text).trim();
    check({ now: true, showError: true });
    if (!joined && links.length > 1) showPasted(links);
    if (lastUrl && lastUrl === before) onSame();
    if (touch) input.blur();
    else input.focus();
  };

  fillLink = fill;

  const incoming = (text) => (allLinks(text).length <= BARS && onIncoming(text)) || fill(text);
  takeText = (text) => (text.trim() ? incoming(text) : input.focus());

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

  input.addEventListener('input', () => (allLinks(input.value).length > 1 ? fill(input.value) : check())); // several: a phone keyboard's paste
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
    if (button.disabled) return; // its dialog is open already
    button.disabled = true;
    const f = await window.api.pickFile().catch((e) => showToast(e.message)); // a phone copies it first, and may be full
    button.disabled = input.disabled;
    if (f?.files) takeMany(f);
    else loadFile(f);
  };
  openFile = pickFile;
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

  takeFile = loadFile;
  let lists = 0;
  takeMany = ({ files, links }) => {
    if (files?.length === 1) return loadFile(files[0]);
    const n = (files || links).length;
    clearTimeout(timer);
    timer = null;
    showPasted([]);
    picked = input.readOnly = true;
    input.value = `${n} ${files ? 'files' : 'links'}`;
    clearButton.hidden = false;
    badge.hidden = false;
    badge.textContent = files ? 'Files' : 'Links';
    setError('');
    lastUrl = `list:${++lists}`; // never the same as before
    onChange({ url: lastUrl, platform: files ? 'file' : 'other', name: badge.textContent, files, links });
    if (touch) input.blur();
    else input.focus();
  };

  // Nothing to paste keeps the current link. The Paste button pastes into this bar, Ctrl+V into the next free one.
  const pasteWith = async (use) => {
    const text = await clipboardText();
    if (text.trim()) use(text);
    else input.focus();
  };
  pasteLink = () => pasteWith(incoming);
  $('paste').addEventListener('click', () => (files ? pickFile() : pasteWith(fill)));

  // The whole window takes a drop and says so, on top of everything (a popover: also over Settings).
  const sheet = h('div', { className: 'drop-sheet', popover: 'manual', innerHTML: `${icons.download}<b>Drop to load it</b><span class="hint">Links, videos, pictures or sounds</span>` });
  sheet.setAttribute('aria-hidden', 'true');
  document.body.append(sheet);
  let gone;
  const showDrop = (on) => {
    clearTimeout(gone);
    if (on) gone = setTimeout(showDrop, 1000, false); // a drag that ended elsewhere: its events have stopped
    if (on !== sheet.matches(':popover-open')) sheet.togglePopover(on);
  };
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    const usable = !draggedOut() && !input.disabled && e.dataTransfer.types.some((t) => /^(Files|text\/(uri-list|plain))$/.test(t));
    if (!usable) e.dataTransfer.dropEffect = 'none';
    showDrop(usable);
  });
  window.addEventListener('dragleave', (e) => !e.relatedTarget && showDrop(false));
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    showDrop(false);
    if (draggedOut()) return; // from this window itself
    // Read now: the drop's data is gone after an await.
    const list = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    const link = allLinks(list).length > 1 ? list : list.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#'));
    // Files from the computer (desktop) load as if picked with Files, whichever button is shown, and a text file as the links
    // in it; an image dragged from a web page has no path there, so its link is used as before.
    const asked = e.dataTransfer.files.length && window.api.dropFiles?.(e.dataTransfer.files).catch(() => null);
    const dropped = asked && (await asked);
    if (input.disabled) return;
    if (dropped?.files) takeMany(dropped);
    else if (dropped?.text != null) {
      const links = allLinks(dropped.text);
      if (links.length > 1 && links.length <= BARS) fill(dropped.text), onAll(links), showPasted([]);
      else if (links.length) incoming(links.join('\n'));
      else setError('There are no links in this text file.');
    }
    else if (link) incoming(link);
    else if (dropped?.folder) showToast('A folder cannot be loaded. Drop the files that are in it.');
  });
}
