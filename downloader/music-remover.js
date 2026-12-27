// Remove music (More options): keeps a saved MP4's or MP3's voices and drops its music with the UVR-MDX-NET Voc_FT
// model. Its sound is decoded to raw 44.1 kHz stereo, separated (music-model.js: desktop worker, or Android's
// engine) and put back: an MP4's as AAC with the picture and subtitles copied, an MP3's as MP3 with its cover and tags. The raw files sit next to the video,
// named after it (a canceled download's cleanup finds them), and are removed after; a failed or canceled
// run leaves the video as it was. Resolves with the saved file (`out`: the file itself, or another name), or null for a
// video without sound (left as it is). onProgress({ percent, stage }). loud: an MP3 at the usual volume (loudness.js), which is that
// of what is left.
const fs = require('fs');
const { runFfmpeg, probe } = require('./ffmpeg');
const { separate } = require('./music-model');
const { levelFilter } = require('./loudness');

const FAILED = 'Could not remove the music from this file.';
const RAW = ['-f', 'f32le', '-ac', '2', '-ar', '44100'];

// When a file's sound (or its picture: 'v') starts, in seconds; a video's sound may start after its picture, which the raw audio does not keep.
const startOf = async (file, of = 'a') => Number((await probe(file, [], ['-map', `0:${of}:0`, `-frames:${of}`, '1', `-${of}f`, of === 'a' ? 'ashowinfo' : 'showinfo', '-f', 'null', '-'])).match(/\bpts_time:([\d.]+)/)?.[1]) || 0;

function removeMusic(file, { seconds, reset, onProgress, out = file, loud = false }) {
  const dot = file.lastIndexOf('.');
  const stem = file.slice(0, dot);
  const input = `${stem}.music-in.raw`, voices = `${stem}.music-out.raw`;
  const progress = (from, span) => (p) => onProgress({ percent: from + span * p, stage: 'Removing music' });
  let step = null, cancelled = false;

  const promise = (async () => {
    const next = (start) => {
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      step = start();
      return step.promise;
    };
    try {
      onProgress({ percent: 0, stage: 'Removing music' });
      if (!/ Audio: /.test(await probe(file))) return null; // no sound: no music to remove, the video stays as it is
      const late = /\.mp3$/i.test(file) ? 0 : await startOf(file);
      await next(() => runFfmpeg(['-i', file, '-map', '0:a:0', '-vn', '-sn', ...RAW], { tmp: `${stem}.music-tmp.raw`, file: input, seconds, onProgress: progress(0, 0.05), error: FAILED }));
      await next(() => separate(input, voices, { reset, onProgress: progress(0.05, 0.9), error: FAILED }));
      fs.rmSync(input, { force: true });
      const level = loud ? await next(() => levelFilter(voices, RAW)) : '';
      const output = /\.mp3$/i.test(file)
        ? ['-map', '1:a', '-map', '0:v?', '-map_metadata', '0', '-c:v', 'copy', ...(level ? ['-filter:a', level] : []), '-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3']
        : ['-map', '0:v', '-map', '1:a', '-map', '0:s?', '-c:v', 'copy', '-c:s', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
      await next(() => runFfmpeg(['-i', file, ...(late ? ['-itsoffset', String(late)] : []), ...RAW, '-i', voices, ...output], { tmp: `${stem}.music-tmp${file.slice(dot)}`, file: out, seconds, onProgress: progress(0.95, 0.05), error: FAILED }));
      return out;
    } finally {
      for (const f of [input, voices]) {
        try {
          fs.rmSync(f, { force: true });
        } catch {} // locked: the cleanup of a canceled download or the next start removes it
      }
    }
  })();

  const cancel = () => {
    cancelled = true;
    step?.cancel();
  };
  return { promise, cancel };
}

module.exports = { removeMusic, startOf, FAILED };
