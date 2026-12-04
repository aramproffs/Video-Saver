// Android version of downloader/http.js: the same calls over native HTTP (CapacitorHttp follows
// redirects and reads other sites, which the WebView cannot); files are saved by VideoFiles.download.
import { CapacitorHttp } from '@capacitor/core';
import { VideoFiles } from './host/files.js';
import cookies from '../../downloader/cookies.js';

// Same browser headers as desktop: TikTok sends a post's data with its desktop page.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const NETWORK = 'No network connection. Check your connection and try again.';

function headersFor(url, extra) {
  const cookie = cookies.header(url); // the saved sign-in, for this site only
  return { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', referer: 'https://www.tiktok.com/', ...(cookie && { cookie }), ...extra };
}

async function get(url, headers, disableRedirects = false) {
  let r;
  try {
    r = await CapacitorHttp.get({ url, headers: headersFor(url, headers), responseType: 'text', connectTimeout: 20000, readTimeout: 20000, disableRedirects });
  } catch {
    throw new Error(NETWORK);
  }
  if (r.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
  return r;
}

// Where a short link leads, read from the redirects one by one (as on desktop).
export async function finalUrl(url) {
  for (let i = 0; i < 5; i++) {
    const { headers = {} } = await get(url, undefined, true);
    const next = headers.Location || headers.location;
    if (!next) break;
    url = new URL(next, url).href;
  }
  return url;
}

export const text = async (url, headers) => {
  const { data } = await get(url, headers);
  return typeof data === 'string' ? data : JSON.stringify(data ?? '');
};

export async function json(url, headers) {
  try {
    return JSON.parse(await text(url, headers));
  } catch {
    return null; // TikTok answers refused API calls with an empty page
  }
}

export async function save(url, file, headers) {
  try {
    await VideoFiles.download({ url, path: file, headers: headersFor(url, headers) });
  } catch (e) {
    throw new Error(/HTTP \d+/.test(e.message) ? `Download failed: ${e.message}` : NETWORK);
  }
}
