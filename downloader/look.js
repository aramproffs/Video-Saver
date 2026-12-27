// More options > Crop or turn: a video turned by quarter turns, mirrored, and cut to a part of its picture, as ffmpeg's
// filters. look: { turn: 0 | 90 | 180 | 270 (clockwise), flip, x, y, w, h }: the part as fractions of the turned picture.
const TURN = { 90: 'transpose=clock', 180: 'hflip,vflip', 270: 'transpose=cclock' };
const share = (v, or) => (Number.isFinite(v) ? Math.min(1, Math.max(0, Math.round(v * 1e5) / 1e5)) : or);

function partOf(look) {
  const w = Math.max(0.02, share(look?.w, 1)), h = Math.max(0.02, share(look?.h, 1));
  return { x: Math.min(share(look?.x, 0), 1 - w), y: Math.min(share(look?.y, 0), 1 - h), w, h };
}

// '' when the picture stays as it is. Even sizes, as every encode needs (speed-args.js EVEN).
function lookFilter(look) {
  if (!look) return '';
  const { x, y, w, h } = partOf(look);
  const n = (v) => String(Math.round(v * 1e5) / 1e5);
  const cut = w < 1 || h < 1;
  return [TURN[look.turn], look.flip && 'hflip', cut && `crop=w=trunc(iw*${n(w)}/2)*2:h=trunc(ih*${n(h)}/2)*2:x=iw*${n(x)}:y=ih*${n(y)}`].filter(Boolean).join(',');
}

// The size a picture has after it.
function lookSize({ width, height }, look) {
  const { w, h } = partOf(look);
  const [a, b] = [90, 270].includes(look?.turn) ? [height, width] : [width, height];
  const even = (v) => Math.max(2, Math.trunc(v / 2) * 2);
  return { width: even(a * w), height: even(b * h) };
}

module.exports = { lookFilter, lookSize };
