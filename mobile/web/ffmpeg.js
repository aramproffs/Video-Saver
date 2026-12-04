// Android version of downloader/ffmpeg.js: the same command through the VideoEngine plugin (the
// engine's own ffmpeg), which swaps tmp in for file on success and deletes it otherwise.
import { VideoEngine } from './engine.js';
import { speedProgress } from '../../downloader/speed-args.js';

let seq = 0;

export function runFfmpeg(args, { tmp, file, seconds, onProgress = () => {}, error }) {
  const id = `ffmpeg-${Date.now()}-${++seq}`;
  let cancelled = false;

  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => {
      if (e.id !== id) return;
      const p = speedProgress(e.line, seconds, 1);
      if (p != null) onProgress(p);
    });
    try {
      const r = await VideoEngine.ffmpeg({ id, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, tmp], tmp, file });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw new Error(error);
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
