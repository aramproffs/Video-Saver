// A live stream (YouTube, Twitch...), recorded from now on by ffmpeg straight from the links yt-dlp reads, until stop() or
// its end. It is written as an MPEG-TS next to the saved file ("<name>.live-tmp.ts"), which stays good up to its last
// second whatever happens to the app, and then becomes an MP4 (copied) or MP3. pause() (the app is closed) leaves that file:
// resumed (opts.left), what there is of it is saved, instead of going on. So does a last step that failed (`recorded` on its error).
const fs = require('fs');
const path = require('path');
const { runFfmpeg, runLive, probe } = require('./ffmpeg');
const { sanitize, unique, keepsName } = require('./filename');
const { metaArgs } = require('./mp3-tags');
const { cookieOf } = require('./watch');
const { startOf } = require('./music-remover');

const NOTHING = 'Nothing was recorded. The stream may have ended.';
const FAILED = 'Could not save this file.';

// What an MPEG-TS cannot hold: such a stream is written as Matroska, which stays good in the same way (ffmpeg reads a file by
// what is in it, so its name stays). So are a picture and a sound that come apart: one may start much later, and is not found in a TS then.
const NOT_TS = /^(av01|av1|vp0?[89]|vorbis|opus|flac)/i;

// The formats a recording can use, best first: { url, headers, size, h264, mkv: whether it needs Matroska, track: its number in a
// DASH list, which is one address for all of them }. yt-dlp lists the worst first.
function liveSources(raw) {
  const usable = (raw.formats || []).filter((f) => /^https?:/.test(f.url || '') && /^(m3u8|https?$|http_dash_segments$)/.test(f.protocol || '') && f.format_note !== 'storyboard');
  const of = (f) => ({ ...(f.manifest_url && /dash/.test(f.protocol) ? { url: f.manifest_url, track: f.manifest_stream_number } : { url: f.url }), headers: { ...f.http_headers, ...(cookieOf(f.cookies) && { Cookie: cookieOf(f.cookies) }) }, mkv: [f.vcodec, f.acodec].some((c) => NOT_TS.test(c || '')), size: Math.min(f.width || f.height || 0, f.height || f.width || 0), h264: /^(avc1|h264)/i.test(f.vcodec || '') });
  const best = (a, b) => b.size - a.size || b.h264 - a.h264;
  return {
    both: usable.filter((f) => f.vcodec !== 'none' && f.acodec !== 'none').map(of).sort(best),
    picture: usable.filter((f) => f.vcodec !== 'none' && f.acodec === 'none').map(of).sort(best),
    sound: usable.filter((f) => f.vcodec === 'none' && f.acodec !== 'none').map(of).reverse(),
  };
}

const inputOf = ({ url, headers }) => ['-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join(''), '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '20', '-rw_timeout', '20000000', '-i', url];

function record(v, opts, dir, onProgress) {
  const mp3 = opts.format === 'mp3' || v.audioOnly;
  const ext = mp3 ? 'mp3' : 'mp4';
  const max = /^\d+$/.test(opts.quality) ? Number(opts.quality) * 1.12 : Infinity;
  const pick = (list) => list.find((f) => f.size <= max) || list.at(-1);
  const { both, picture, sound } = v.live;
  // One source with both; else a picture and a sound of their own. An MP3 needs the sound alone, or the smallest with it.
  const sources = mp3 ? [sound[0] || both.at(-1)] : both.length ? [pick(both)] : [pick(picture), sound[0]];
  const lower = !mp3 && sources[0]?.size > 0 && both.length > 0 && picture.length > 0 && pick(picture).size <= max && pick(picture).size > sources[0].size * 1.12; // said in the note
  // What was recorded already keeps its name; the finished file gets another one when something else has that name.
  const base = opts.left || keepsName(dir, opts, ext) ? opts.base : unique(dir, sanitize(opts.name || '') || sanitize(v.names?.[opts.names] || v.title || '') || v.id, ext, /^(ts|live-tmp\.ts)$/);
  const target = path.join(dir, `${keepsName(dir, { base }, ext) ? base : unique(dir, base, ext)}.${ext}`);
  const ts = path.join(dir, `${base}.live-tmp.ts`);
  let step = null, stopped = '', seconds = 0;
  let recorded = false; // there is something in it: from then on only a cancel throws it away
  const halt = () => {
    if (stopped === 'cancel' || stopped === 'pause') throw new Error(stopped);
  };
  const promise = (async () => {
    if (!opts.left) {
      onProgress({ percent: 0, stage: 'Recording', live: { seconds: 0, bytes: 0 } });
      const used = sources.filter(Boolean);
      if (!used.length) throw new Error(NOTHING);
      // Picture and sound apart: each list starts at another second, which isync keeps (else both would count from 0), also over 10
      // seconds, which ffmpeg takes for a jump. One address for both (DASH) is opened once.
      const [first, second] = used;
      const same = second?.url === first.url;
      const inputs = [...inputOf(first), ...(second && !same ? ['-dts_delta_threshold', '60', '-isync', '0', ...inputOf(second)] : [])];
      const maps = second ? ['-map', `0:${first.track ?? 'v:0'}`, '-map', `${same ? 0 : 1}:${second.track ?? 'a:0'}`] : mp3 ? ['-map', `0:${first.track ?? 'a:0'}`] : ['-map', '0:v:0', '-map', '0:a:0?'];
      step = runLive([...inputs, ...maps, '-c', 'copy', '-f', second || first.mkv ? 'matroska' : 'mpegts'], ts, (p) => {
        seconds = p.seconds;
        onProgress({ percent: 0, stage: 'Recording', live: p });
      });
      const ended = await step.promise; // the stream ended, stop() ended it, or it broke off: what is there is saved
      halt();
      if (!ended.bytes) throw new Error(NOTHING);
    }
    onProgress({ percent: 0, stage: 'Saving the recording', live: { seconds, saving: true } });
    const text = await probe(ts);
    if (text && !(mp3 ? / Audio: / : / Video: /).test(text)) throw new Error(NOTHING);
    recorded = true;
    halt();
    const time = text.match(/Duration: (\d+):(\d\d):(\d\d)/);
    seconds = time ? time[1] * 3600 + time[2] * 60 + Number(time[3]) : seconds;
    // One of the two that starts later: not every player waits for it. So a picture cuts the sound before it, and a sound is silent until then.
    const [seen, heard] = mp3 || !/ Audio: /.test(text) ? [0, 0] : await Promise.all([startOf(ts, 'v'), startOf(ts)]);
    halt();
    const apart = Math.abs(seen - heard) > 0.2;
    step = runFfmpeg([...(apart && seen > heard ? ['-ss', String(seen)] : []), '-i', ts, ...(mp3 ? ['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', ...metaArgs({ title: v.title })] : ['-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', ...(apart ? ['-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart'])], { tmp: path.join(dir, `${base}.file-tmp.${ext}`), file: target, seconds, onProgress: (percent) => onProgress({ percent, stage: 'Saving the recording', live: { seconds, saving: true } }), error: FAILED });
    await step.promise;
    drop();
    const height = Number((await probe(target)).match(/ Video: .*?, (\d+)x(\d+)/)?.slice(1).sort((a, b) => a - b)[0]) || 0;
    return { file: target, title: v.title, platform: v.site, format: ext, quality: mp3 ? 'MP3' : height ? `${height}p` : 'Live', note: lower ? 'This stream has its higher resolutions without sound, so the best one with sound was recorded.' : '', clip: false, length: seconds };
  })().catch((e) => {
    if (stopped === 'pause') throw Object.assign(new Error('Paused'), { paused: true });
    if (recorded && stopped !== 'cancel') throw Object.assign(e, { recorded }); // only its last step failed: a retry does that again
    drop();
    throw stopped === 'cancel' ? Object.assign(new Error('Download canceled.'), { cancelled: true }) : e;
  });
  function drop() {
    try {
      fs.rmSync(ts, { force: true });
    } catch {} // locked: the clean-up of a canceled download removes it
  }
  const end = (how) => {
    if (!stopped || stopped === 'stop') stopped = how; // the app may close, or a cancel come, while it is saved
    if (how === 'stop') step?.stop?.();
    else step?.cancel();
  };
  return { promise, stop: () => end('stop'), cancel: () => end('cancel'), pause: () => end('pause'), marker: base };
}

module.exports = { liveSources, record };
