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

export function register() {}
