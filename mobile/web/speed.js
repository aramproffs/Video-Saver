// Android version of downloader/speed.js: the same ffmpeg command (downloader/speed-args.js), run by
// the VideoEngine plugin with the engine's own ffmpeg. The file is still in the app's work folder here.
import { VideoEngine } from './engine.js';
import { speedArgs, speedProgress } from '../../downloader/speed-args.js';

let seq = 0;

export function applySpeed(file, factor, seconds, onProgress, stereo) {
  const id = `speed-${Date.now()}-${++seq}`;
  const { tmp, args } = speedArgs(file, factor, stereo);
  let cancelled = false;

  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => {
      if (e.id !== id) return;
      const p = speedProgress(e.line, seconds, factor);
      if (p != null) onProgress(p);
    });
    try {
      // On success the plugin swaps tmp in for the file; otherwise it deletes tmp.
      const r = await VideoEngine.ffmpeg({ id, args, tmp, file });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw new Error('Could not change the speed of this file.');
      return file;
    } finally {
      sub.remove();
    }
  })();

  const cancel = () => {
    cancelled = true;
    VideoEngine.cancel({ id });
  };
  return { promise, cancel };
}
