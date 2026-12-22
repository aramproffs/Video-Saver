// Android version of downloader/music-model.js: Remove music's model step through the VideoEngine plugin
// (MusicRemover.kt), which reports "P|<0..1>" lines and deletes its output when it fails or is canceled.
import { VideoEngine } from './engine.js';
import { stepError } from '../../downloader/errors.js';

let seq = 0;

export function separate(input, output, { reset, onProgress, error }) {
  const id = `music-${Date.now()}-${++seq}`;
  let cancelled = false;

  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => {
      const p = e.id === id && e.line.match(/^P\|([\d.eE-]+)$/);
      if (p) onProgress(Number(p[1]));
    });
    try {
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true }); // meanwhile: nothing to stop yet
      const r = await VideoEngine.removeMusic({ id, input, output, reset });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw new Error(stepError(r.err, error));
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
