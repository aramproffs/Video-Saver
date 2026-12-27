// Android version of downloader/http.js: the same calls over native HTTP (CapacitorHttp follows
// redirects and reads other sites, which the WebView cannot); files are saved by VideoFiles.download.
import { CapacitorHttp } from '@capacitor/core';
import { VideoFiles } from './host/files.js';
import cookies from '../../downloader/cookies.js';
import { SLOW } from '../../downloader/errors.js';

// Same browser headers as desktop: TikTok sends a post's data with its desktop page.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
// A signed-out browser opening a page (no sign-in or referer): Instagram and Facebook send a post's data only then.
const NAVIGATE = { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'sec-fetch-user': '?1', 'upgrade-insecure-requests': '1' };
const NETWORK = 'No network connection. Check your connection and try again.';

const TIKTOK = /tiktok|byte|muscdn/i; // as on desktop, only its own servers get the referer
function headersFor(url, extra) {
  const cookie = cookies.header(url); // the saved sign-in, for this site only
  return { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...(TIKTOK.test(new URL(url).hostname) && { referer: 'https://www.tiktok.com/' }), ...(cookie && { cookie }), ...extra };
}

async function get(url, headers, disableRedirects = false, page = false) {
  url = url.replace(/^http:/i, 'https:'); // Android loads nothing over plain http
  let r;
  try {
    r = await CapacitorHttp.get({ url, headers: page ? NAVIGATE : headersFor(url, headers), responseType: 'text', connectTimeout: 20000, readTimeout: 20000, disableRedirects });
  } catch (e) {
    throw new Error(/timed? ?out/i.test(e?.message) ? SLOW : NETWORK);
  }
  if (r.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
  return r;
}

// Where a short link leads, read from the redirects one by one (as on desktop).
export async function finalUrl(url) {
  for (let i = 0; i < 5; i++) {
    const { headers = {} } = await get(url, undefined, true);
    const next = headers.Location || headers.location;
    if (!next || !/^https?:/.test(new URL(next, url).protocol)) break;
    url = new URL(next, url).href;
  }
  return url;
}

export const text = async (url, headers, page = false) => {
  const { data } = await get(url, headers, false, page);
  return typeof data === 'string' ? data : JSON.stringify(data ?? '');
};
export const page = (url) => text(url, undefined, true);

export async function json(url, headers) {
  const body = await text(url, headers); // offline or too many requests: that error, as on desktop
  try {
    return JSON.parse(body);
  } catch {
    return null; // TikTok answers refused API calls with an empty page
  }
}

let saves = 0;
// signal: stops it midway (a cancel).
export async function save(url, file, headers, signal) {
  const id = `save-${++saves}`;
  const stop = () => VideoFiles.cancelDownload({ id });
  try {
    if (signal?.aborted) throw new Error('canceled');
    signal?.addEventListener('abort', stop);
    await VideoFiles.download({ id, url, path: file, headers: headersFor(url, headers) });
  } catch (e) {
    if (/ENOSPC|no space left/i.test(e.message)) throw new Error('Not enough disk space in the save folder.');
    throw new Error(/HTTP \d+/.test(e.message) ? `Download failed: ${e.message}` : /timed? ?out/i.test(e.message) ? SLOW : NETWORK);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}
