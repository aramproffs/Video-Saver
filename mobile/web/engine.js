import { registerPlugin } from '@capacitor/core';

// The native download engine (mobile/android/engine/VideoEnginePlugin.kt).
export const VideoEngine = registerPlugin('VideoEngine');

const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));

// Unpacks Python/yt-dlp/ffmpeg on first launch, then updates yt-dlp like the desktop app does on
// every launch (YouTube changes often; the bundled copy ages). Downloads wait for this, at most
// 30 s for the update. Resolves { version, workDir }.
export const engineReady = VideoEngine.init().then(async (info) => {
  try {
    const r = await Promise.race([VideoEngine.update(), timeout(30000)]);
    return { ...info, version: r.version || info.version };
  } catch {
    return info; // offline or GitHub unreachable: keep the current copy
  }
});
