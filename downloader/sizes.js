// Estimated download size (bytes) per quality option, from the format list yt-dlp already returned.
// It mirrors the selectors: the best video up to the cap (H.264 preferred at equal size) plus the best audio.
const { capOf } = require('./qualities');
const isVideo = (f) => f.vcodec && f.vcodec !== 'none';
const hasAudio = (f) => f.acodec && f.acodec !== 'none';
const h264 = (f) => /^(avc1|h264)/i.test(f.vcodec || '');
// TikTok's own H.264 copy ("play") comes with no size or bitrate; the bt= in its link is the bitrate in 1024 bit/s.
const kbps = (f) => f.tbr || (Number(/[?&]bt=(\d+)/.exec(f.url || '')?.[1]) || 0) * 1.024;
const bytesOf = (f, seconds) => f.filesize || f.filesize_approx || kbps(f) * 125 * seconds;

function estimateSizes(raw, key, qualities, vertical) {
  const seconds = raw.duration || 0;
  const formats = raw.formats || [];
  const dim = vertical ? 'width' : 'height';
  const audio = formats
    .filter((f) => hasAudio(f) && !isVideo(f))
    .sort((a, b) => /mp4a/.test(b.acodec) - /mp4a/.test(a.acodec) || (b.abr || 0) - (a.abr || 0))[0];
  const total = (v) => (v ? bytesOf(v, seconds) + (hasAudio(v) || !audio ? 0 : bytesOf(audio, seconds)) : 0);
  // Same order as the yt-dlp sort we pass (-S res,fps,vcodec:h264,acodec:aac): a combined H.264+AAC
  // file wins over video-only at the same resolution and frame rate, then the larger one.
  // Direct https files are preferred over streamed (m3u8) copies, whose size is only a rough guess.
  const aac = (f) => /^mp4a|aac/i.test(f.acodec || '');
  const direct = (f) => /^https?$/.test(f.protocol || 'https');
  const best = (cap) =>
    formats
      .filter((f) => isVideo(f) && (!cap || (f[dim] || 0) <= cap))
      .sort(
        (a, b) =>
          (b[dim] || 0) - (a[dim] || 0) ||
          Math.round(b.fps || 0) - Math.round(a.fps || 0) ||
          h264(b) - h264(a) ||
          aac(b) - aac(a) ||
          direct(b) - direct(a) ||
          bytesOf(b, seconds) - bytesOf(a, seconds)
      )[0];
  const worst = () =>
    formats.filter((f) => isVideo(f) && f.height).sort((a, b) => a.height - b.height || h264(b) - h264(a) || (a.tbr || 0) - (b.tbr || 0))[0];

  // Without its sound (Remove sound): the video stream alone; a file with its sound in it loses its audio bitrate.
  const silent = (v) => (!v ? 0 : hasAudio(v) ? Math.max(0, bytesOf(v, seconds) - (v.abr || 0) * 125 * seconds) : bytesOf(v, seconds));

  // MP3 is encoded at 192 kbps: 24,000 bytes per second. `muted`: each quality's size without its sound.
  const sizes = { mp3: seconds * 24000, muted: {} };
  for (const q of qualities) {
    const v = key === 'tiktok' ? (q.id === 'hd' ? best(0) : worst()) : best(q.id === 'best' ? 0 : capOf(Number(q.id)));
    sizes[q.id] = total(v);
    sizes.muted[q.id] = silent(v);
  }
  return sizes;
}

module.exports = { estimateSizes };
