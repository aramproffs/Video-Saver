import { registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';

// Links shared to the app (share sheet): the link goes into the link field and its info is fetched, like a paste (renderer/components/url-input.js).
export const VideoShare = registerPlugin('VideoShare');
const $ = (id) => document.getElementById(id);

function give(text) {
  if (!$('url')) return;
  window.pendingLink = text; // read by url-input when the page has not started yet
  window.dispatchEvent(new CustomEvent('shared-link', { detail: text }));
}
// With "Download as soon as a link is pasted" on, a shared link starts by itself, and the app then steps back: the one it was
// shared from shows again, and the notification says how far the download is. Not when something is asked meanwhile, or the
// app has been touched since.
let shared = false;
window.addEventListener('pointerdown', () => (shared = false), true);
VideoShare.addListener('link', ({ text }) => {
  shared = true;
  give(text);
});
window.addEventListener('auto-started', () => {
  if (!shared) return;
  setTimeout(() => {
    if (shared && !document.querySelector('dialog[open]') && !$('progress').hidden) App.minimizeApp();
    shared = false;
  }, 900);
});

// "Paste link" on the app icon's menu: the copied link, which Android shows an app only once its window has the focus.
VideoShare.addListener('paste', async () => {
  for (let i = 0; i < 30 && !document.hasFocus(); i++) await new Promise((r) => setTimeout(r, 100));
  const { text } = await VideoShare.readClipboard().catch(() => ({ text: '' }));
  if (text?.trim()) give(text);
  else $('url')?.focus();
});
