// The small preview frames a site keeps for its own seek bar (yt-dlp lists YouTube's as "storyboard" formats), for the
// clip bar (renderer/components/clip-bar.js): sheets of cols x rows frames, each w x h, one every `every` seconds, or null.
function storyboard(raw) {
  const sheets = (raw.formats || []).filter((f) => f.format_note === 'storyboard' && f.fragments?.length && f.fps > 0 && f.columns > 0 && f.rows > 0 && f.width > 0 && f.height > 0);
  // The smallest that is still sharp in a bar about 48 px high, else the largest there is.
  const [best] = sheets.sort((a, b) => (b.height >= 90) - (a.height >= 90) || (a.height >= 90 ? a.height - b.height : b.height - a.height));
  const urls = best?.fragments.map((x) => x.url);
  if (!urls?.every((u) => /^https:\/\//.test(u || ''))) return null;
  return { urls, cols: best.columns, rows: best.rows, w: best.width, h: best.height, every: 1 / best.fps };
}

module.exports = { storyboard };
