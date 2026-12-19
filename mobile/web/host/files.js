import { registerPlugin } from '@capacitor/core';

// Native file operations (mobile/android/engine/VideoFilesPlugin.kt).
export const VideoFiles = registerPlugin('VideoFiles');

// What the shared code's fs.existsSync/statSync see for saved files, keyed by the history "file"
// path. Saved files are content URIs on Android, so this is filled ahead of time (refresh / publish).
export const fileState = new Map();

// Names of the partial files in the work folder; android-api.js fills it in from the history.
export const workFiles = { list: () => [] };

// Checks every saved file in the history (exists, size) before the history list is built.
export async function refresh(entries) {
  const saved = entries.filter((h) => h.status === 'done' && h.uri);
  if (!saved.length) return;
  const { files } = await VideoFiles.stat({ uris: saved.map((h) => h.uri) });
  files.forEach((f, i) => fileState.set(saved[i].file, { exists: f.exists, size: f.size }));
}
