import { Capacitor } from '@capacitor/core';
import { VideoFiles } from './files.js';

// Android version of main/thumbs.js: same save/prune, files kept in app storage.
// The renderer shows them through window.api.thumbSrc (a WebView file address).
export async function save(id, url) {
  if (!url) return null;
  try {
    return (await VideoFiles.saveThumb({ id, url })).path;
  } catch {
    return null;
  }
}

export function prune(entries) {
  const keep = entries.map((h) => h.thumb?.split('/').pop()).filter(Boolean);
  VideoFiles.pruneThumbs({ keep }).catch(() => {});
}

// { <history id>: its picture as a data: URL }, for a backup; the newest first, up to 8 MB together (a phone's memory).
export async function asData(entries) {
  const out = {};
  let left = 8 * 1024 * 1024;
  for (const h of entries) {
    if (!h.thumb) continue;
    try {
      const blob = await (await fetch(Capacitor.convertFileSrc(`file://${h.thumb}`))).blob();
      if (blob.size > left) continue;
      left -= blob.size;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg'; // every one is named .jpg
      out[h.id] = `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
    } catch {} // gone: its row shows an icon there
  }
  return out;
}

export function register() {}
