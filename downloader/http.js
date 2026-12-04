// HTTP for TikTok pages, APIs and files, from the main process. Android swaps in mobile/web/http.js
// (native HTTP: the WebView cannot read other sites' pages or redirects).
const fs = require('fs');
const cookies = require('./cookies');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const HEADERS = { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', referer: 'https://www.tiktok.com/' };
const NETWORK = 'No network connection. Check your connection and try again.';

async function request(url, { headers, redirect = 'follow', timeout = 20000 } = {}) {
  const cookie = cookies.header(url); // the saved sign-in, for this site only
  let res;
  try {
    res = await fetch(url, { redirect, headers: { ...HEADERS, ...(cookie && { cookie }), ...headers }, signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new Error(NETWORK);
  }
  if (res.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
  return res;
}

// Where a short link leads, read from the redirects without loading the final page.
async function finalUrl(url) {
  for (let i = 0; i < 5; i++) {
    const res = await request(url, { redirect: 'manual' });
    const next = res.headers.get('location');
    await res.body?.cancel();
    if (!next) break;
    url = new URL(next, url).href;
  }
  return url;
}

const text = async (url, headers) => (await request(url, { headers })).text();

async function json(url, headers) {
  const body = await text(url, headers);
  try {
    return JSON.parse(body);
  } catch {
    return null; // TikTok answers refused API calls with an empty page
  }
}

// Saves a file (a slide, a sound) to disk.
async function save(url, file, headers) {
  const res = await request(url, { headers, timeout: 60000 });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  await fs.promises.writeFile(file, Buffer.from(await res.arrayBuffer()));
}

module.exports = { finalUrl, text, json, save };
