// A proxy set in the system (Windows, macOS): the window and yt-dlp use it, but neither Node's requests (downloader/http.js,
// watch.js) nor ffmpeg look for one there. They get it here; asked again whenever the window comes back, since it may change.
const { session } = require('electron');
const http = require('http');

const own = Object.keys(process.env).some((k) => /^https?_proxy$/i.test(k)); // set by hand: that one, for all of them
let used = '';
let undo = null;

async function useSystemProxy() {
  if (own) return void (undo ??= http.setGlobalProxyFromEnv());
  const found = await session.defaultSession.resolveProxy('https://www.tiktok.com/').catch(() => ''); // "PROXY 10.0.0.1:8080; DIRECT"
  const proxy = found.match(/^(?:PROXY|HTTPS) ([^;\s]+)/)?.[1] || '';
  if (proxy === used) return;
  used = proxy;
  undo?.();
  undo = null;
  for (const k of ['http_proxy', 'https_proxy', 'no_proxy']) delete process.env[k];
  if (!proxy) return;
  Object.assign(process.env, { http_proxy: `http://${proxy}`, https_proxy: `http://${proxy}`, no_proxy: 'localhost,127.0.0.1' });
  undo = http.setGlobalProxyFromEnv();
}

module.exports = { useSystemProxy };
