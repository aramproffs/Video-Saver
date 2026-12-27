// "Save each chapter as its own file" (More options): a finished video or MP3 cut into its chapters by ffmpeg, picture
// and sound copied as they are. MP4 can start only at a keyframe: the bit before the chapter is in the file, marked to
// be skipped, as players do. Named "<name> - 1. <chapter>".
const path = require('path');
const { runFfmpeg } = require('./ffmpeg');
const { unique, fit } = require('./filename');

const FAILED = 'Could not cut this video into its chapters.';

// name: the video's, without a "(1)" its own file may have; tmp: where ffmpeg writes. chapters: [{ title, start, end }] in the video's seconds; speed: the file plays that much faster. kept: file names an
// earlier, interrupted run made, which are written again. onFile(name): a file about to be written. mp3: its tags
// (mp3-tags.js), or null for a video. Resolves [{ file, name, title, clip, length }].
function splitChapters(file, chapters, { dir, name: video, tmp, speed, mp3, kept, onFile, onProgress }) {
  const ext = path.extname(file).slice(1);
  let step = null;
  let cancelled = false;
  const promise = (async () => {
    const digits = String(chapters.length).length;
    const parts = [];
    for (const [i, c] of chapters.entries()) {
      if (cancelled) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
      const n = String(i + 1).padStart(digits, '0');
      const wanted = `${fit(video, 90, 110)} - ${n}. ${fit(c.title, 60, 75) || 'Chapter'}`;
      const name = kept.includes(`${wanted}.${ext}`) ? wanted : unique(dir, wanted, ext);
      onFile(`${name}.${ext}`);
      const cut = ['-ss', String(c.start / speed), ...(i < chapters.length - 1 ? ['-to', String(c.end / speed)] : [])];
      const own = mp3
        ? ['-map', '0:a:0', '-map', '0:v?', '-id3v2_version', '3', '-metadata', `track=${i + 1}/${chapters.length}`, ...(mp3.more && mp3.title ? ['-metadata', `album=${mp3.album || mp3.title}`] : [])]
        : ['-map', '0:v:0', '-map', '0:a?', '-map_chapters', '-1', '-movflags', '+faststart'];
      const target = path.join(dir, `${name}.${ext}`);
      step = runFfmpeg([...cut, '-i', file, ...own, '-c', 'copy', '-metadata', `title=${c.title}`], {
        tmp,
        file: target,
        seconds: (c.end - c.start) / speed,
        onProgress: (p) => onProgress((i + p) / chapters.length),
        error: FAILED,
      });
      await step.promise;
      parts.push({ file: target, name, title: c.title, clip: { start: c.start, end: c.end }, length: (c.end - c.start) / speed });
    }
    return parts;
  })();
  const cancel = () => {
    cancelled = true;
    step?.cancel();
  };
  return { promise, cancel };
}

module.exports = { splitChapters };
