// A loaded video's subtitles in one language, read by yt-dlp into a folder of the app's own and gone again, kept for the
// session: what is said and when ([{ start, end, text }]) for "Find what is said" (More options > Download a clip), and as
// plain text to copy (Audio > Plain text).
const path = require('path');
const { run } = require('./runner');
const { cuesOf } = require('./cues');
const { plainText } = require('./subtitle-files');
const textFile = require('./text-file');

const read = new Map(); // link and language -> the promise of { srt, cues }
let count = 0;

// track: { code, auto }, as the info lists them. linkArgs: index.js's.
function subtitlesOf(url, { code, auto }, dir, linkArgs) {
  const key = `${url} ${code} ${!!auto}`;
  if (!read.has(key)) {
    const words = load(url, code, auto, dir, linkArgs);
    read.set(key, words);
    words.catch(() => read.delete(key)); // tried again when asked again
  }
  return read.get(key);
}

async function load(url, code, auto, dir, linkArgs) {
  const base = `media-saver-words-${process.pid}-${++count}`;
  const file = path.join(dir, `${base}.${code}.srt`);
  try {
    await run(['--skip-download', auto ? '--write-auto-subs' : '--write-subs', '--sub-langs', code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), '--convert-subs', 'srt', '--retries', '3', '--socket-timeout', '15', '-P', dir, '-o', `${base}.%(ext)s`, ...linkArgs(url)], () => {}).promise;
    const srt = await textFile.read(file).catch(() => '');
    const cues = cuesOf(srt);
    if (!cues.length) throw new Error('The subtitles of this video could not be read.');
    return { srt, cues };
  } finally {
    for (const end of ['srt', 'vtt']) await textFile.remove(path.join(dir, `${base}.${code}.${end}`));
  }
}

const wordsOf = async (...args) => (await subtitlesOf(...args)).cues;
const textOf = async (...args) => plainText((await subtitlesOf(...args)).srt);

module.exports = { wordsOf, textOf };
