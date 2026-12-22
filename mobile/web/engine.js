import { registerPlugin } from '@capacitor/core';
import { get } from './host/settings.js';

// The native download engine (mobile/android/engine/VideoEnginePlugin.kt).
export const VideoEngine = registerPlugin('VideoEngine');

// Settings > Download engine (prefs.engineChannel).
const channel = () => (get().engineChannel === 'nightly' ? 'nightly' : 'stable');

// The library says "yt-dlp 2026.11.23" (or "yt-dlp nightly ..."); Settings adds "yt-dlp" itself.
const plain = (v) => String(v || '').replace(/^yt-dlp\s+/i, '');

// Unpacks Python/yt-dlp/ffmpeg on first launch. Resolves { version, workDir }; yt-dlp runs wait only for this.
export const engineInit = VideoEngine.init().then((info) => ({ ...info, version: plain(info.version) }));

// The plugin downloads a new yt-dlp next to the one in use and swaps it in between two runs, so links are read and
// downloads go on meanwhile.
let updating = null;
let target = ''; // the channel `updating` goes to
let version = null;

// Updates yt-dlp to the latest build of the chosen channel. Resolves { ok, version }.
export async function updateEngine() {
  const info = await engineInit;
  if (updating && target !== channel()) await updating; // another channel was picked meanwhile
  if (!updating) target = channel();
  // One update at a time (the start-up one, Settings, "Update engine and retry"): a second request waits for
  // it instead of replacing yt-dlp twice at once. Offline: the current copy stays.
  updating ??= VideoEngine.update({ channel: channel() }).catch(() => null).finally(() => (updating = null));
  const r = await updating;
  version = plain(r?.version) || version || info.version;
  return { ok: !!r, version };
}

// Like the desktop app on every launch (sites change often; the bundled copy ages): 10 s after start-up
// so the first link does not compete with it. Resolves { version, workDir } with the new version.
export const engineReady = engineInit.then(async (info) => {
  await new Promise((r) => setTimeout(r, 10000));
  return { ...info, version: (await updateEngine()).version };
});
export const engineVersion = async () => version || (await engineInit).version;
