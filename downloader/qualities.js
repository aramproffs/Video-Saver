// YouTube quality options: only the resolutions the video really has, plus "Best (4320p)" when the best
// format is above the top one listed (an 8K or odd-sized video). Otherwise "Best" would only repeat the
// top resolution ("Best (2160p)" next to "4K"), so it is left out.
const STEPS = [2160, 1440, 1080, 720, 480, 360, 240, 144];
const LABELS = { 2160: '4K' }; // short, so four qualities fit in a row on a phone
// A size within 12% of a step is listed as that step (1072 and 1096 are 1080p), so picking the step takes
// up to its cap (formats.js, sizes.js): an ultrawide 2560x1096 listed as 1080p gets that, not 1920x822.
const SHARPEN_MAX = 1080; // above it, the encode takes very long and the file gets huge
const capOf = (p) => Math.floor(p * 1.12);

// What Sharpened sharpens: the highest resolution up to 1080p, else the lowest there is (as formats.js capped); 0: not known.
function sharpenedRes(sizes) {
  const hd = sizes.filter((d) => d <= capOf(SHARPEN_MAX));
  return hd.length ? Math.max(...hd) : sizes.length ? Math.min(...sizes) : 0;
}

function youtubeQualities(raw, vertical) {
  const dim = vertical ? 'width' : 'height'; // the short side, so "1080p" means the same for Shorts
  const sizes = raw.formats.filter((f) => f.vcodec !== 'none' && f[dim]).map((f) => f[dim]); // some sites give a size but no codec
  const has = (p) => sizes.some((d) => Math.abs(d - p) <= p * 0.12); // 1072 still counts as 1080
  const steps = STEPS.filter(has);
  const max = Math.max(0, ...sizes);
  // "1080p60": the pictures a second of what a cap downloads (the largest size, then the most: platforms.js), named from 48.
  const fast = (cap) => {
    const within = raw.formats.filter((f) => f.vcodec !== 'none' && f[dim] && f[dim] <= cap);
    const top = Math.max(0, ...within.map((f) => f[dim]));
    const fps = Math.round(Math.max(0, ...within.filter((f) => f[dim] === top).map((f) => f.fps || 0)));
    return fps >= 48 ? fps : '';
  };
  const options = steps.map((p) => ({ id: String(p), label: `${LABELS[p] || `${p}p`}${fast(capOf(p))}`, available: true, reason: '' }));
  if (!steps.length || max > capOf(steps[0])) options.unshift({ id: 'best', label: max ? `Best (${max}p${fast(Infinity)})` : 'Best available', available: true, reason: '' });
  // Sharpened and Sharpened CRF 20 (speed-args.js) sharpen the HD version: the best one up to 1080p (`res`: as listed).
  const hd = sharpenedRes(sizes);
  for (const [id, label] of [['sharpen', 'Sharpened'], ['sharpen20', 'Sharpened CRF 20']]) options.push({ id, label, res: hd, available: true, reason: '' });
  return options;
}

module.exports = { youtubeQualities, capOf, SHARPEN_MAX };
