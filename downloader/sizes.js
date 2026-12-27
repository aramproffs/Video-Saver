// Estimated download size (bytes) per quality option, from the format list yt-dlp already returned.
// It mirrors the selectors: the best video up to the cap (H.264 preferred at equal size) plus the best audio;
// TikTok's HD and Normal as formats.js picks them. Each option gets sizesOf's numbers, which size-estimate.js turns
// into the size of what is saved (a clip, another speed, Remove sound).
const { capOf, SHARPEN_MAX } = require('./qualities');
const { tiktokPicks, kbps } = require('./formats');
const isVideo = (f) => f.vcodec !== 'none'; // a codec that is not given is one: some sites give none
const hasAudio = (f) => f.acodec !== 'none';
// yt-dlp's order for vcodec:h264: H.264, older or unnamed ones, then H.265, VP9, HDR VP9 and AV1.
const LATER = [/^(hvc|hev|[hx]265)/i, /^vp0?9(?!\.0?2)/i, /^vp0?9/i, /^av0?1/i];
const codecAt = (f) => (/^(avc|[hx]264)/i.test(f.vcodec || '') ? 0 : 2 + LATER.findIndex((r) => r.test(f.vcodec || '')));
const bytesOf = (f, seconds) => f.filesize || f.filesize_approx || kbps(f) * 125 * seconds;
// The separate sound merged with a video-only format: AAC first, then the higher bitrate.
const audioOf = (formats) => formats.filter((f) => hasAudio(f) && !isVideo(f)).sort((a, b) => /mp4a/.test(b.acodec) - /mp4a/.test(a.acodec) || (b.abr || 0) - (a.abr || 0))[0];

// The sound inside a file with video (bytes): its abr, else a fifth of its bitrate up to 80 kbps (TikTok gives no abr;
// its files carry 32 to 130 kbps of sound).
function soundBytes(f, seconds) {
  if (!hasAudio(f) || !isVideo(f) || !seconds) return 0;
  const bytes = bytesOf(f, seconds);
  return Math.min(bytes, (f.abr || Math.min(80, (0.2 * bytes * 8) / seconds / 1000)) * 125 * seconds);
}

// The picture's size (bytes) after one of the app's x264 encodes (speed-args.js) of file f: 'p12' a clip (Sharpened's
// settings), 'p20' a speed change (CRF 20), 's12' Sharpened, 's20' Sharpened CRF 20. Measured on 19 videos (TikTok's own
// copies, uploads it keeps as they are, YouTube in H.264 and AV1): from TikTok it grows about `grow` times from an
// H.265 copy (starved of bits, where the encode keeps every flaw) and `growAvc` times from an H.264 one, which ends
// near `cap` bits per pixel each second however high its own bitrate (an upload kept as it is); other sites' pictures
// end near `siteCap` bits per pixel each second whatever their codec and bitrate (unless that low a bitrate grows to
// less). Half were within 20%; the worst 37% below and 71% above (TikTok, a busy picture at 60 fps).
const ENCODES = { p12: [11.84, 4.16, 12.05, 5.24], p20: [3.74, 1.75, 5.53, 1.99], s12: [17.19, 5.45, 14.59, 14.59], s20: [4.74, 2.11, 6.39, 6.39] };
const EFFICIENT = /^(h265|hevc|hvc1|hev1|bytevc1|vp0?9|av01|av1)/i;
function encodedBytes(f, seconds, encode, tiktok) {
  if (!seconds) return 0;
  const [grow, growAvc, cap, siteCap] = ENCODES[encode];
  const efficient = EFFICIENT.test(f.vcodec || '');
  const picture = (Math.max(0, bytesOf(f, seconds) - soundBytes(f, seconds)) * 8) / seconds; // bits per second
  const ceiling = (tiktok ? (efficient ? Infinity : cap) : siteCap) * (f.width * f.height || Infinity);
  const bits = Math.min((efficient ? grow : growAvc) * picture, ceiling);
  return Math.round((bits / 8) * seconds);
}

// One option's sizes: as downloaded (with its sound; `audio`: the separate sound file merged with a video-only one),
// its sound alone, and its picture after a clip's (p12) and a speed change's (p20) encode.
const sizesOf = (v, audio, seconds, tiktok) =>
  v && {
    size: bytesOf(v, seconds) + (hasAudio(v) || !audio ? 0 : bytesOf(audio, seconds)),
    audio: hasAudio(v) ? soundBytes(v, seconds) : audio ? bytesOf(audio, seconds) : 0,
    p12: encodedBytes(v, seconds, 'p12', tiktok),
    p20: encodedBytes(v, seconds, 'p20', tiktok),
  };

function estimateSizes(raw, key, qualities, vertical) {
  const seconds = raw.duration || 0;
  const formats = raw.formats || [];
  const dim = vertical ? 'width' : 'height';
  const audio = audioOf(formats);
  // Same order as the yt-dlp sort we pass (-S res,fps,vcodec:h264,acodec:aac): a combined H.264+AAC
  // file wins over video-only at the same resolution and frame rate, then the larger one.
  // Direct https files are preferred over streamed (m3u8) copies, whose size is only a rough guess.
  const aac = (f) => /^mp4a|aac/i.test(f.acodec || '');
  const direct = (f) => /^https?$/.test(f.protocol || 'https');
  const within = (cap) =>
    formats
      .filter((f) => isVideo(f) && (!cap || (f[dim] || 0) <= cap))
      .sort(
        (a, b) =>
          (b[dim] || 0) - (a[dim] || 0) ||
          Math.round(b.fps || 0) - Math.round(a.fps || 0) ||
          codecAt(a) - codecAt(b) ||
          aac(b) - aac(a) ||
          direct(b) - direct(a) ||
          bytesOf(b, seconds) - bytesOf(a, seconds)
      )[0];
  // Nothing that small: the smallest there is, as the selector takes (formats.js capped).
  const best = (cap) => within(cap) || formats.filter((f) => isVideo(f) && f[dim] > 0).sort((a, b) => a[dim] - b[dim])[0];
  const tiktok = key === 'tiktok' ? tiktokPicks(formats) : null;

  // MP3 is encoded at 192 kbps: 24,000 bytes per second.
  const sizes = { mp3: seconds * 24000 };
  for (const q of qualities) if (!/^sharpen/.test(q.id)) sizes[q.id] = sizesOf(tiktok ? tiktok[q.id] : best(q.id === 'best' ? 0 : capOf(Number(q.id))), audio, seconds, !!tiktok) || null;
  // Sharpened and Sharpened CRF 20 (not TikTok's: tiktok-versions.js): the encoded picture, and the sound it keeps.
  const hd = !tiktok && best(capOf(SHARPEN_MAX));
  if (hd) for (const [id, encode] of [['sharpen', 's12'], ['sharpen20', 's20']]) sizes[id] = { s: encodedBytes(hd, seconds, encode, false), audio: sizesOf(hd, audio, seconds, false).audio };
  return sizes;
}

module.exports = { estimateSizes, sizesOf, encodedBytes, soundBytes, bytesOf, audioOf };
