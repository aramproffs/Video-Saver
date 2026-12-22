// Android version of downloader/cookie-store.js: the cookies.txt text in localStorage (read by the JS
// side), plus a copy in app storage that the VideoEngine plugin writes for yt-dlp's --cookies.
import { VideoEngine } from './engine.js';

const KEY = 'cookies';
let file = '';

export const read = () => localStorage.getItem(KEY) || '';

const sync = () => VideoEngine.setCookies({ text: read() }).then((r) => (file = r.path || ''), () => (file = ''));

export function write(text) {
  localStorage.setItem(KEY, text);
  sync();
}

export function remove() {
  localStorage.removeItem(KEY);
  sync();
}

export const path = () => (read() ? file : '');

// yt-dlp rewrites its --cookies file on exit, so the plugin gives each run a copy of its own (VideoEnginePlugin.kt).
export const runCopy = path;
export const dropCopy = () => {};

sync(); // at start: the copy for yt-dlp
