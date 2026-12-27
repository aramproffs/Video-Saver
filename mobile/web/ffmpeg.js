// Android version of downloader/ffmpeg.js: the same command through the VideoEngine plugin (the
// engine's own ffmpeg), which swaps tmp in for file on success and deletes it otherwise.
import { Capacitor } from '@capacitor/core';
import { VideoEngine } from './engine.js';
import { speedProgress, oneImage } from '../../downloader/speed-args.js';
import { stepError } from '../../downloader/errors.js';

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
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true }); // meanwhile: nothing to stop yet
      const r = await VideoEngine.ffmpeg({ id, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, ...oneImage(tmp), tmp], tmp, file });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw new Error(stepError(r.err, error));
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

// downloader/ffmpeg.js's runLive: a live stream recorded into `file`, which stays however it ends.
export function runLive(args, file, onProgress) {
  const id = `live-${Date.now()}-${++seq}`;
  const now = { seconds: 0, bytes: 0 };
  let cancelled = false;
  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => {
      if (e.id !== id) return;
      const [key, value] = e.line.split('=');
      if (key === 'out_time_us' && Number(value) > 0) now.seconds = Number(value) / 1e6;
      else if (key === 'total_size') now.bytes = Number(value) || now.bytes;
      else if (key === 'progress') onProgress({ ...now }); // the last line of each report
    });
    try {
      if (cancelled) return now;
      const r = await VideoEngine.ffmpeg({ id, args: ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args, file], tmp: file, file, live: true });
      return { ...now, bytes: r.bytes || 0 };
    } catch {
      return { ...now, bytes: 0 };
    } finally {
      sub.remove();
    }
  })();
  const cancel = () => {
    cancelled = true;
    VideoEngine.cancel({ id });
  };
  return { promise, stop: () => VideoEngine.stop({ id }), cancel };
}

// What ffmpeg prints about a file (`ffmpeg -i`, which ends with an error: no output), for files picked on the
// phone (downloader/local-file.js). The plugin's tmp/file pair names nothing, since nothing is written.
export function probe(file, before = [], after = []) {
  const id = `probe-${Date.now()}-${++seq}`;
  const lines = [];
  let cancelled = false;
  const promise = (async () => {
    const sub = await VideoEngine.addListener('line', (e) => e.id === id && lines.push(e.line));
    try {
      if (!cancelled) await VideoEngine.ffmpeg({ id, args: ['-hide_banner', ...before, '-i', file, ...after], tmp: `${file}.probe`, file: `${file}.probe` }).catch(() => {});
    } finally {
      sub.remove();
    }
    return lines.join('\n');
  })();
  const cancel = () => {
    cancelled = true;
    VideoEngine.cancel({ id });
  };
  return Object.assign(promise, { cancel });
}

// downloader/ffmpeg.js's frame: the picture is written next to the picked file (its own folder in the app's cache,
// removed with it), then read back as a data: URL; '' when ffmpeg fails. A few run at once (the clip bar's): eight
// names take turns, so the folder does not fill up.
export async function frame(file, args) {
  const n = ++seq;
  const out = `${file.slice(0, file.lastIndexOf('/'))}/frame-${n % 8}.jpg`;
  const r = await VideoEngine.ffmpeg({ id: `frame-${Date.now()}-${n}`, args: ['-y', '-hide_banner', ...args, `${out}.tmp.jpg`], tmp: `${out}.tmp.jpg`, file: out }).catch(() => null);
  if (r?.code !== 0) return '';
  try {
    const blob = await (await fetch(`${Capacitor.convertFileSrc(`file://${out}`)}?${n}`)).blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}
