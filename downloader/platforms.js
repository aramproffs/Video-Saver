const formats = require('./formats');
const { youtubeQualities } = require('./qualities');

const isVideo = (f) => f.vcodec !== 'none';

const youtube = {
  name: 'YouTube',
  // Prefer H.264 + AAC so the merged MP4 plays everywhere.
  args: ['-S', 'res,fps,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4'],
  qualities: youtubeQualities,
  selector: (q, v) => (q.id === 'best' ? formats.best : formats.capped(v.vertical ? 'width' : 'height', q.id)),
  fileTag: (q, v) => (v.vertical ? '%(width)sp' : '%(height)sp'),
  result(q, actual) {
    if (q.id === 'best') return { quality: actual ? `${actual}p` : 'Best', note: '' };
    const fell = actual > 0 && actual < q.id * 0.9;
    return { quality: fell ? `${actual}p` : q.label, note: fell ? `${q.label} is not offered for this video, so this is the best available.` : '' };
  },
};

const tiktok = {
  name: 'TikTok',
  // At equal resolution prefer H.264, which plays in more apps than H.265.
  args: ['-S', 'res,vcodec:h264', '--merge-output-format', 'mp4'],
  qualities(raw) {
    const sizes = new Set(raw.formats.filter((f) => isVideo(f) && f.height).map((f) => f.height));
    return [
      { id: 'hd', label: 'HD', available: true, reason: '' },
      { id: 'normal', label: 'Normal', available: sizes.size > 1, reason: 'the same as HD for this video' },
    ];
  },
  selector: (q) => (q.id === 'hd' ? formats.best : formats.worst),
  fileTag: (q) => q.label,
  result: (q, actual) => ({ quality: actual ? `${q.label} (${actual}p)` : q.label, note: '' }),
};

function keyOf(raw) {
  const k = (raw.extractor_key || '').toLowerCase();
  return k.startsWith('youtube') ? 'youtube' : k.startsWith('tiktok') ? 'tiktok' : null;
}

module.exports = { youtube, tiktok, keyOf };
