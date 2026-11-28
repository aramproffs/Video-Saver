// YouTube quality options: "Best available" plus only the resolutions the video really has.
const STEPS = [2160, 1440, 1080, 720, 480, 360];
const LABELS = { 2160: '4K (2160p)' };

function youtubeQualities(raw, vertical) {
  const dim = vertical ? 'width' : 'height'; // the short side, so "1080p" means the same for Shorts
  const sizes = raw.formats.filter((f) => f.vcodec && f.vcodec !== 'none' && f[dim]).map((f) => f[dim]);
  const has = (p) => sizes.some((d) => Math.abs(d - p) <= p * 0.12); // 1072 still counts as 1080
  return [
    { id: 'best', label: 'Best available', available: true, reason: '' },
    ...STEPS.filter(has).map((p) => ({ id: String(p), label: LABELS[p] || `${p}p`, available: true, reason: '' })),
  ];
}

module.exports = { youtubeQualities };
