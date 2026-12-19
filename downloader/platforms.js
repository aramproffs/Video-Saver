const formats = require('./formats');
const { youtubeQualities, capOf, SHARPEN_MAX } = require('./qualities');

const youtube = {
  name: 'YouTube',
  // Prefer H.264 + AAC so the merged MP4 plays everywhere.
  args: ['-S', 'res,fps,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4'],
  qualities: youtubeQualities,
  // Sharpened: the HD version, sharpened after the download (index.js).
  selector: (q, v) => (q.id === 'best' ? formats.best : formats.capped(v.vertical ? 'width' : 'height', capOf(/^sharpen/.test(q.id) ? SHARPEN_MAX : q.id))),
  // Within 12% of the step is that step, as listed (qualities.js).
  result(q, actual) {
    if (q.id === 'best') return { quality: actual ? `${actual}p` : 'Best', note: '' };
    const fell = actual > 0 && actual < q.id * 0.88;
    const rose = actual > capOf(q.id); // nothing that small: the smallest there is (formats.js)
    const note = fell ? 'so this is the best available' : rose ? 'so this is the smallest available' : '';
    return { quality: fell || rose ? `${actual}p` : q.label, note: note && `${q.label} is not offered for this video, ${note}.` };
  },
};

const tiktok = {
  name: 'TikTok',
  // At equal resolution prefer H.265, which usually looks better than H.264 (the download says which players open it).
  args: ['-S', 'res,vcodec:h265', '--merge-output-format', 'mp4'],
  qualities(raw) {
    const { normal, lower } = formats.tiktokPicks(raw.formats);
    return [
      { id: 'hd', label: 'HD', available: true, reason: '' },
      { id: 'normal', label: 'Normal', available: !!normal, reason: lower ? 'no smaller than HD for this video' : 'the same as HD for this video' },
    ];
  },
  // Normal: its version (formats.js tiktokPicks, kept as v.normal) on any of its servers, else the smallest file.
  selector: (q, v) => (q.id === 'hd' ? formats.best : v.normal ? `${formats.byId(v.normal)}/${formats.worst}` : formats.worst),
  result: (q, actual) => ({ quality: actual ? `${q.label} (${actual}p)` : q.label, note: '' }),
};

// Every other site yt-dlp reads (Facebook, Instagram, X, Odysee, SoundCloud...): resolutions as on YouTube.
// The site's own name comes with each video (index.js).
const other = { ...youtube, name: '' };

function keyOf(raw) {
  const k = (raw.extractor_key || '').toLowerCase();
  return k.startsWith('youtube') ? 'youtube' : k.startsWith('tiktok') ? 'tiktok' : 'other';
}

module.exports = { youtube, tiktok, other, keyOf };
