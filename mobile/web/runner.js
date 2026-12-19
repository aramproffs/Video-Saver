// Android stand-in for downloader/runner.js: the same run(args, onLine) -> { promise, cancel },
// but yt-dlp runs through the VideoEngine plugin instead of a child process.
import { VideoEngine, engineInit, engineIdle, runs } from './engine.js';
import { friendlyError } from '../../downloader/errors.js';
import cookies from '../../downloader/cookies.js';

// Same defaults as desktop; ffmpeg and the JS runtime (QuickJS) are added by the native library.
const BASE = ['--no-playlist', '--no-warnings', '--encoding', 'utf-8'];
let seq = 0;

export function run(args, onLine) {
  const id = `run-${Date.now()}-${++seq}`;
  let cancelled = false;
  const lines = [];

  const promise = (async () => {
    await engineInit;
    await engineIdle();
    if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
    runs.active++;
    const sub = onLine
      ? await VideoEngine.addListener('line', (e) => {
          if (e.id !== id) return;
          lines.push(e.line);
          onLine(e.line);
        })
      : null;
    const jar = cookies.forRun(); // sign-in cookies ride along when some are saved
    try {
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true }); // meanwhile: nothing to stop yet
      // stream=true merges stderr into the line events (progress goes to stderr when --print is used).
      const r = await VideoEngine.run({ id, args: [...BASE, ...jar.args, ...args], stream: !!onLine });
      if (cancelled || r.cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      if (r.code !== 0) throw new Error(friendlyError(`${lines.join('\n')}\n${r.out || ''}\n${r.err || ''}`));
      return r.out || '';
    } finally {
      runs.active--;
      sub?.remove();
      jar.done();
    }
  })();

  const cancel = () => {
    cancelled = true;
    VideoEngine.cancel({ id });
  };
  return { promise, cancel };
}
