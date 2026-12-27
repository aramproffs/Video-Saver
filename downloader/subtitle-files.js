// Audio > Subtitles or Plain text: a video's subtitles alone, in one language or several, each as "<name>.<language>.srt" or, without
// the times, as text to read ("<name>.<language>.txt"). A language the video lacks is left out and named in the note; the
// result has the shape of a download's (index.js), with `parts` for more than one file.
const fs = require('fs');
const path = require('path');
const { run } = require('./runner');
const { sanitize, unique, literal } = require('./filename');
const { ownSubtitles } = require('./subtitles');
const textFile = require('./text-file');
const { blocksOf, rolling, signs } = require('./cues');

const NONE = 'This video has no subtitles in the languages you chose.';

// The words of an .srt as paragraphs: a new one after a pause of 3 seconds, or at a line's end once it is long. Auto
// captions repeat each line while the next one comes in: it is taken once. Chinese and Japanese put no space between lines.
const NO_SPACE = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const flow = (lines) => lines.reduce((all, l) => `${all}${NO_SPACE.test(all.at(-1)) && NO_SPACE.test(l[0]) ? '' : ' '}${l}`);
function plainText(srt) {
  const paragraphs = [];
  let lines = [], last = ['', ''], ended = 0;
  const close = () => {
    if (lines.length) paragraphs.push(flow(lines));
    lines = [];
  };
  const blocks = blocksOf(srt);
  const rolls = rolling(blocks) || blocks.length < 5; // too few to tell
  for (const { from, to, lines: words } of blocks) {
    if (from - ended > 3 || (lines.join(' ').length > 600 && /[.!?…。！？]$/.test(lines.at(-1)))) close();
    for (const w of words) {
      if (rolls && last.includes(w)) continue;
      lines.push(w);
      last = [last[1], w];
    }
    ended = Math.max(ended, to);
  }
  close();
  return paragraphs.join('\n\n');
}

// opts: { languages: [{ code, auto, label }], as: 'srt' | 'txt', name, names, base, own }. onOwn: index.js's.
function downloadSubtitles(url, v, opts, dir, onProgress, linkArgs, onOwn = () => {}) {
  const wanted = (opts.languages || []).map((l) => ({ ...ownSubtitles(l, v.subtitles), label: l.label }));
  const ext = opts.as === 'txt' ? 'txt' : 'srt';
  const taken = new RegExp(`^(${wanted.map((l) => l.code.replace(/[^\w-]/g, '\\$&')).join('|')})\\.(srt|txt|vtt)$`, 'i');
  const filesOf = (base, codes) => codes.flatMap((code) => ['vtt', 'srt', 'txt'].map((end) => `${base}.${code}.${end}`));
  // A resumed one keeps its name, unless another file got it meanwhile.
  const free = opts.base && filesOf(opts.base, wanted.map((l) => l.code)).every((n) => opts.own?.includes(n) || !fs.existsSync(path.join(dir, n)));
  const base = free ? opts.base : unique(dir, sanitize(opts.name || '') || sanitize(v.names?.[opts.names] || v.title || '') || v.id, ext, taken);
  const written = new Map(); // language code -> the file yt-dlp wrote
  let pausing = false, stopped = false;
  const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });
  onProgress({ percent: 0, stage: 'Downloading subtitles' });
  const kinds = [...(wanted.some((l) => l.auto !== true) ? ['--write-subs'] : []), ...(wanted.some((l) => l.auto) ? ['--write-auto-subs'] : [])];
  // -i: one language the site refuses does not take the others with it.
  const job = run(['-i', '--skip-download', '--retries', '3', '--socket-timeout', '15', ...kinds, '--sub-langs', wanted.map((l) => l.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(','), '--convert-subs', 'srt', '-P', dir, '-o', `${literal(base)}.%(ext)s`, ...linkArgs(url)], (line) => {
    const file = line.match(/Writing video subtitles to: (.+?)\s*$/)?.[1];
    const code = file && wanted.find((l) => path.basename(file).startsWith(`${base}.${l.code}.`))?.code;
    if (code) written.set(code, path.join(dir, `${base}.${code}.srt`)), onOwn(filesOf(base, [...written.keys()]));
    if (/^ERROR/.test(line)) written.delete(line.match(/subtitles for '([^']+)'/)?.[1]); // refused after it was named
    onProgress({ percent: Math.min(0.9, written.size / (wanted.length + 1)), stage: 'Downloading subtitles' });
  });
  const promise = job.promise
    .catch((e) => {
      if (e.cancelled || !written.size) throw e; // some came: they are kept
    })
    .then(async () => {
      const parts = [];
      for (const l of wanted) {
        if (stopped) throw canceled();
        const srt = written.get(l.code);
        const text = srt && (await textFile.read(srt).catch(() => ''));
        if (!text) continue;
        const file = ext === 'srt' ? srt : srt.replace(/srt$/, 'txt');
        if (ext === 'txt') {
          await textFile.write(file, plainText(text));
          await textFile.remove(srt);
        } else if (signs(text) !== text) await textFile.write(file, signs(text));
        parts.push({ file, title: v.title, quality: `${ext === 'txt' ? 'Text' : 'Subtitles'}, ${l.label || l.code}`, opts: { languages: [l] } });
      }
      if (!parts.length) throw new Error(NONE);
      onProgress({ percent: 1, stage: 'Finishing' });
      const lacks = wanted.filter((l) => !parts.some((p) => p.opts.languages[0].code === l.code)).map((l) => l.label || l.code);
      return { file: parts[0].file, title: v.title, platform: v.site, format: 'subs', quality: parts[0].quality, note: lacks.length ? `Not available: ${lacks.join(', ')}.` : '', clip: false, ...(parts.length > 1 && { parts }) };
    })
    .catch(async (e) => {
      for (const n of filesOf(base, wanted.map((l) => l.code))) await textFile.remove(path.join(dir, n));
      throw pausing ? Object.assign(new Error('Paused'), { paused: true }) : stopped ? canceled() : e;
    });
  const cancel = () => ((stopped = true), job.cancel());
  return { promise, cancel, pause: () => ((pausing = true), cancel()), marker: base };
}

module.exports = { downloadSubtitles, plainText };
