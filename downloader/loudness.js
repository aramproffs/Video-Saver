// "Same volume" for MP3s (More options): how loud a file's sound is, measured by ffmpeg (EBU R128), and the audio filter
// that brings it to TARGET, the level YouTube and most music apps play at. One gain for the whole file, so quiet and loud
// parts keep their difference; peaks that would go over the top are held by a limiter. '' when it is right already, silent
// or cannot be measured. Returns { promise, cancel }; canceled, it gives '' too. before: ffmpeg options in front of the input (a clip's -ss and -to); cut: filters that come first (speed-args.js: startAt).
const { probe } = require('./ffmpeg');

const TARGET = -14; // LUFS
const TOP = -1; // dB

function levelFilter(file, before = [], cut = []) {
  const measuring = probe(file, before, ['-map', '0:a:0', '-vn', '-af', [...cut, `loudnorm=I=${TARGET}:TP=${TOP}:LRA=11:print_format=json`].join(','), '-f', 'null', '-']);
  return { promise: measuring.then(filterOf), cancel: measuring.cancel };
}

function filterOf(text) {
  const read = (key) => Number(text.match(new RegExp(`"${key}"\\s*:\\s*"(-?[\\d.]+)"`))?.[1] ?? NaN);
  const gain = TARGET - read('input_i');
  if (!Number.isFinite(gain) || Math.abs(gain) < 0.5 || gain > 45) return '';
  const over = !(read('input_tp') + gain <= TOP);
  return `volume=${gain.toFixed(2)}dB${over ? `,alimiter=limit=${(10 ** (TOP / 20)).toFixed(3)}:level=0` : ''}`;
}

module.exports = { levelFilter };
