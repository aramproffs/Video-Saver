import { $, h } from '../lib/dom.js';

const input = $('url');
const badge = $('badge');
const msg = $('url-msg');
const section = $('url-section');

const HOSTS = [
  [/(^|\.)youtube\.com$|^youtu\.be$/, 'youtube', 'YouTube'],
  [/(^|\.)tiktok\.com$/, 'tiktok', 'TikTok'],
];
const INVALID = 'Paste a link to a YouTube or TikTok video.';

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
  const hit = HOSTS.find(([re]) => re.test(u.hostname.toLowerCase()));
  return hit && u.pathname.length > 1 ? { url: u.href, platform: hit[1], name: hit[2] } : { error: true };
}

export function setError(text, retry) {
  input.setAttribute('aria-invalid', String(!!text));
  msg.replaceChildren();
  if (!text) return;
  msg.append(h('span', { textContent: text }));
  if (retry) msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: 'Try again', onclick: retry }));
}

export function setDisabled(disabled) {
  input.disabled = disabled;
  $('paste').disabled = disabled;
}

export function init({ onChange, onSubmit }) {
  let timer;
  let lastUrl = null;

  // Valid links load after a short pause; errors wait for blur, paste or Enter so typing is not interrupted.
  const check = ({ now = false, showError = false } = {}) => {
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
  const fill = (text) => {
    input.value = (text.match(/https?:\/\/\S+/i)?.[0] || text).trim();
    input.focus();
    check({ now: true, showError: true });
  };

  // Links from outside the page (Android share sheet): one that arrived before start-up waits in
  // window.pendingLink; later ones come as a "shared-link" event.
  if (window.pendingLink) fill(window.pendingLink);
  window.pendingLink = null;
  window.addEventListener('shared-link', (e) => !input.disabled && fill(e.detail));

  input.addEventListener('input', () => check());
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    fill(e.clipboardData.getData('text'));
  });
  input.addEventListener('blur', () => check({ now: true, showError: true }));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    check({ now: true, showError: true });
    onSubmit();
  });
  $('paste').addEventListener('click', async () => fill(await navigator.clipboard.readText().catch(() => '')));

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
