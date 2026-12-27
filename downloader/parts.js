// More options > Download a clip > Add another part: several parts of one video in one download. Each is saved as a clip by
// itself (save: index.js's download for this link or file), then stays a file of its own or all become one video or MP3,
// copied one after another. The result has the shape of a download's, with `parts` for more than one file.
const fs = require('fs');
const path = require('path');
const { runFfmpeg, probe } = require('./ffmpeg');
const { sanitize, short, free, unique, keepsName } = require('./filename');
const { joinPaths } = require('./join');
const textFile = require('./text-file');

const FAILED = 'The parts could not be put together.';

function saveParts(save, v, opts, dir, onProgress, onOwn) {
  const { parts, join } = opts.clip;
  const mp3 = v.audioOnly || v.media === 'audio' || opts.format === 'mp3';
  const ext = mp3 ? 'mp3' : 'mp4';
  const kept = opts.own || [];
  const title = short(dir, sanitize(opts.name || '') || sanitize(v.names?.[opts.names] || v.title || '') || 'Clip', ' - part 20'.length);
  const others = mp3 || /^(mp4|webm|mkv|mov)$/;
  const single = opts.base && !fs.existsSync(path.join(dir, `${opts.base}.${ext}`)) ? opts.base : unique(dir, title, ext, others);
  // One file for all: its parts are named after it, as its temp files are. Else "<name> - part 2", all with the same " (1)" when
  // one of the names is taken. Resumed, they keep the names they had, which the first one's tells (opts.base).
  const named = (tag) => parts.map((_p, i) => (join ? `${single}.part-tmp-${i + 1}` : `${title} - part ${i + 1}${tag}`));
  const first = `${title} - part 1`;
  let bases = named(opts.base?.startsWith(first) ? opts.base.slice(first.length) : '');
  const same = join || (opts.base === bases[0] && bases.every((base) => keepsName(dir, { base, own: kept }, ext)));
  if (!same) {
    bases = named('');
    for (let n = 1; bases.some((b) => free(dir, b, ext, others) !== b); n++) bases = named(` (${n})`);
  }
  const own = new Set(kept);
  const files = bases.map((b) => path.join(dir, `${b}.${ext}`));
  let step = null, stopped = false, pausing = false;
  const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });
  const drop = async (list) => {
    for (const f of list) await textFile.remove(f);
  };

  const promise = (async () => {
    if (same) await drop(files); // of a run that was paused or that the app was closed in
    const saved = []; // { i, r }: a part's number and result; an MP3 leaves out one without any sound
    for (const [i, { start, end }] of parts.entries()) {
      if (stopped) throw canceled();
      const tell = (p) => onProgress({ ...p, stage: `Part ${i + 1} of ${parts.length}: ${p.stage}` });
      for (const n of [`${bases[i]}.${ext}`, `${bases[i]}.${ext}.part`]) own.add(n);
      onOwn([...own]);
      const tags = opts.tags && { ...opts.tags, title: `${opts.tags.title || v.tags?.title || v.title} (part ${i + 1})` };
      const one = { ...opts, clip: { start, end }, name: bases[i], base: bases[i], own: [`${bases[i]}.${ext}`], ...(!join && mp3 && tags && { tags }) };
      step = save(one, tell, (names) => (names.forEach((n) => own.add(n)), onOwn([...own])));
      await step.promise.then((r) => saved.push({ i, r }), (e) => {
        if (!e.quiet || stopped) throw e;
      });
    }
    if (!saved.length) throw new Error('There is no sound in these parts.');
    const left = parts.map((_p, i) => i + 1).filter((n) => !saved.some(({ i }) => i + 1 === n));
    const silence = left.length ? `${left.length > 1 ? 'Parts' : 'Part'} ${left.join(', ')} had no sound and ${left.length > 1 ? 'were' : 'was'} left out.` : '';
    const speed = Number(opts.speed) || 1;
    const seconds = saved.reduce((n, { i }) => n + parts[i].end - parts[i].start, 0) / speed;
    const first = saved[0].r;
    const note = [...new Set([...saved.map(({ r }) => r.note), silence].filter(Boolean))].join(' ');
    const ready = saved.map(({ i }) => files[i]);
    if (!join) {
      onProgress({ percent: 1, stage: 'Finishing' });
      return { ...first, note, clip: true, parts: saved.map(({ r, i }) => ({ file: r.file, name: bases[i], title: `${opts.tags?.title || v.title} (part ${i + 1})`, clip: { start: parts[i].start, end: parts[i].end }, length: (parts[i].end - parts[i].start) / speed })) };
    }
    if (stopped) throw canceled();
    const target = path.join(dir, `${single}.${ext}`);
    const tell = (percent) => onProgress({ percent, stage: 'Joining' });
    tell(0);
    const heard = await Promise.all(ready.map(async (f) => / Audio: /.test(await probe(f))));
    if (stopped) throw canceled();
    if (!mp3 && heard.includes(true) && heard.includes(false)) step = joinPaths(ready, { dir, base: single, target, onProgress: tell }); // one is silent
    else {
      const list = path.join(dir, `${single}.file-tmp.txt`);
      await textFile.write(list, ready.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
      // The picture is copied. The sound is written anew in one go: each part's own has a bit of silence at its start.
      // An MP3: copied, with the first part's cover and tags.
      const args = mp3
        ? ['-i', ready[0], '-map', '0:a:0', '-map', '1:v?', '-map_metadata', '1', '-c', 'copy', '-id3v2_version', '3']
        : ['-map', '0:v:0', '-c:v', 'copy', ...(heard[0] ? ['-map', '0:a:0', '-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-b:a', '192k'] : []), '-movflags', '+faststart'];
      step = runFfmpeg(['-f', 'concat', '-safe', '0', '-i', list, ...args], { tmp: path.join(dir, `${single}.file-tmp.${ext}`), file: target, seconds, onProgress: tell, error: FAILED });
      step.promise = step.promise.finally(() => textFile.remove(list));
    }
    await step.promise;
    await drop(files);
    onProgress({ percent: 1, stage: 'Finishing' });
    return { ...first, file: target, note, clip: true, length: seconds };
  })().catch(async (e) => {
    if (!pausing) await drop(files); // the parts that were ready
    throw pausing ? Object.assign(new Error('Paused'), { paused: true }) : stopped ? canceled() : e;
  });
  const cancel = () => ((stopped = true), step?.cancel());
  const pause = () => ((pausing = stopped = true), step?.pause ? step.pause() : step?.cancel());
  return { promise, cancel, pause, marker: join ? single : bases[0] };
}

module.exports = { saveParts };
