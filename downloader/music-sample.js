// "Listen" next to Remove music: five seconds of a video or sound without its music, made as the whole will be
// (music-remover.js), as an MP3 in a data: URL.
const path = require('path');
const { runFfmpeg } = require('./ffmpeg');
const { separate } = require('./music-model');
const { inputOf } = require('./watch');
const textFile = require('./text-file');

const SECONDS = 5;
const FAILED = 'This video could not be read for a sample.';
const RAW = ['-f', 'f32le', '-ac', '2', '-ar', '44100'];
let count = 0;

// read(): the loaded video (index.js's cache) or file (local-file.js). at: the second it starts at. lang: a spoken language other than the original's.
function musicSample(read, at, { dir, reset, lang = '', onProgress = () => {} }) {
  const stem = path.join(dir, `media-saver-sample-${process.pid}-${++count}`);
  const files = ['in.raw', 'out.raw', 'mp3', 'tmp.raw', 'tmp.mp3'].map((end) => `${stem}.${end}`);
  const [input, voices, mp3] = files;
  let step = null, stopped = false;
  const promise = (async () => {
    const next = (job) => {
      if (stopped) throw Object.assign(new Error('Canceled.'), { cancelled: true });
      return (step = job).promise;
    };
    try {
      const v = await read();
      const heard = v.watch?.spoken?.[lang]?.heard || v.watch?.heard;
      const source = v.kind === 'file' ? (v.acodec ? ['-i', v.file] : null) : heard && inputOf(heard);
      if (!source) throw new Error(v.kind === 'file' ? 'This video has no sound.' : FAILED);
      await next(runFfmpeg(['-ss', String(Math.max(0, at)), '-t', String(SECONDS), ...source, '-map', '0:a:0', '-vn', '-sn', ...RAW], { tmp: files[3], file: input, seconds: SECONDS, onProgress: (p) => onProgress(p * 0.2), error: FAILED }));
      await next(separate(input, voices, { reset, onProgress: (p) => onProgress(0.2 + p * 0.75), error: 'The music could not be removed from the sample.' }));
      await next(runFfmpeg([...RAW, '-i', voices, '-c:a', 'libmp3lame', '-b:a', '160k'], { tmp: files[4], file: mp3, seconds: SECONDS, error: FAILED }));
      return await textFile.readData(mp3, 'audio/mpeg');
    } finally {
      for (const f of files) await textFile.remove(f);
    }
  })();
  return { promise, cancel: () => ((stopped = true), step?.cancel()) };
}

module.exports = { musicSample };
