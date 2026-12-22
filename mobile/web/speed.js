// Android version of downloader/speed.js: the same ffmpeg command (downloader/speed-args.js), run by
// the VideoEngine plugin with the engine's own ffmpeg. The file is still in the app's work folder here.
import { VideoEngine } from './engine.js';
import { speedArgs, speedProgress, NO_AUDIO } from '../../downloader/speed-args.js';
import { stepError } from '../../downloader/errors.js';

let seq = 0;

export function applySpeed(file, factor, seconds, onProgress, stereo, mute, sharpen, out = file) {
  const id = `speed-${Date.now()}-${++seq}`;
  const { tmp, args } = speedArgs(file, factor, stereo, mute, sharpen);
  let cancelled = false;

  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => {
      if (e.id !== id) return;
      const p = speedProgress(e.line, seconds, factor);
      if (p != null) onProgress(p);
    });
    try {
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true }); // meanwhile: nothing to stop yet
      // On success the plugin names tmp `out` (the file itself, or another name); otherwise it deletes tmp.
      const r = await VideoEngine.ffmpeg({ id, args, tmp, file: out });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw Object.assign(new Error(stepError(r.err, 'Could not change the speed of this file.')), { noAudio: NO_AUDIO.test(r.err || '') }); // as on desktop
      return out;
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
