// More options > Version (TikTok videos): the files TikTok keeps of a video, best first (resolution, then H.265
// before H.264, then bitrate), which of them HD and Normal save (formats.js), the yt-dlp selector for one, and the
// name it is saved under. yt-dlp lists each version once per server ("<id>-0", "<id>-1"). Left out: the
// watermarked "download" copy, unplayable ones (bytevc2) and files without sound, unless there is a separate sound
// to merge them with (some long videos, whose HD is such a file). The "play" copy is a version of its own: yt-dlp
// drops it when it is one of the others (the same address). "sharpen" (Sharpened) and "sharpen20" (Sharpened CRF 20)
// are HD's version run through ffmpeg (speed-args.js).
const { tiktokPicks, best, byId, kbps, codecRank } = require('./formats');
const { sizesOf, encodedBytes, audioOf } = require('./sizes');

const H264 = /^(avc1|h264)/i;
const H265 = /^(hevc|h265|hvc1|hev1|bytevc1)/i;
const groupOf = (formatId) => formatId.replace(/-\d+$/, '');

// "576p H.264 464 kbps" (without a rate: "576p H.264")
function nameOf(res, vcodec, rate) {
  const codec = H264.test(vcodec) ? 'H.264' : H265.test(vcodec) ? 'H.265' : vcodec.toUpperCase();
  return `${res}p ${codec}${rate > 0 ? ` ${Math.round(rate)} kbps` : ''}`;
}

// { versions: [{ id, res, label, kbps, name, size, audio, p12, p20 }], hd, normal, sharpen, sharpen20 }: hd and normal
// are the ids of the versions they save; each version's sizes as sizes.js sizesOf gives them; sharpen and sharpen20:
// { s, audio }, the picture of Sharpened and Sharpened CRF 20 (sizes.js encodedBytes) and HD's sound, which they keep.
function listVersions(raw, vertical) {
  const res = (f) => (vertical ? f.width : f.height) || 0;
  const audio = audioOf(raw.formats || []); // the separate sound, merged with a video-only version
  const usable = (raw.formats || []).filter(
    (f) => f.vcodec && f.vcodec !== 'none' && ((f.acodec && f.acodec !== 'none') || audio) && res(f) > 0 && f.format_id !== 'download' && !/^bytevc2/i.test(f.vcodec)
  );
  const firsts = new Map(); // one format per version
  for (const f of usable) if (!firsts.has(groupOf(f.format_id))) firsts.set(groupOf(f.format_id), f);
  const versions = [...firsts]
    .map(([id, f]) => ({ id, f, rate: Math.round(kbps(f)) }))
    .sort((a, b) => res(b.f) - res(a.f) || codecRank(b.f) - codecRank(a.f) || b.rate - a.rate)
    .map(({ id, f, rate }) => ({ id, res: res(f), label: nameOf(res(f), f.vcodec, 0), kbps: rate, name: nameOf(res(f), f.vcodec, rate), ...sizesOf(f, audio, raw.duration || 0, true) }));
  const picks = tiktokPicks(raw.formats || []);
  const idOf = (f) => (f && firsts.has(groupOf(f.format_id)) ? groupOf(f.format_id) : '');
  const sharpened = (encode) => picks.hd && { s: encodedBytes(picks.hd, raw.duration || 0, encode, true), audio: sizesOf(picks.hd, audio, raw.duration || 0, true).audio };
  return { versions, hd: idOf(picks.hd), normal: idOf(picks.normal), sharpen: sharpened('s12'), sharpen20: sharpened('s20') };
}

const SHARPENED = { sharpen: 'Sharpened', sharpen20: 'Sharpened CRF 20' }; // their names (speed-args.js: their settings)

// A version by id (any of its servers), else what HD saves, so one TikTok no longer offers still downloads.
const selectorOf = (id) => (SHARPENED[id] ? best : `${byId(id)}/${best}`);

// What a version download is saved as, from what yt-dlp downloaded (`got`: format id, vcodec, kbps) and its short side.
// A re-encoded one (a clip, a speed change) is named by its resolution alone: its codec and bitrate are no longer TikTok's.
// Without its sound (mute) the bitrate is left out too: TikTok's counts the sound.
function resultOf(id, got, actual, reencoded, mute) {
  if (SHARPENED[id]) return { quality: actual ? `${SHARPENED[id]} (${actual}p)` : SHARPENED[id], note: '' };
  if (got && (got.id === id || got.id.startsWith(`${id}-`))) return { quality: reencoded ? `${actual}p` : nameOf(actual, got.vcodec, mute ? 0 : got.kbps), note: '' };
  return { quality: actual ? `HD (${actual}p)` : 'HD', note: 'TikTok did not offer the picked version this time, so the HD one was saved.' };
}

module.exports = { listVersions, selectorOf, resultOf };
