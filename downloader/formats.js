// yt-dlp format selectors. `dim` is the short side: height for landscape, width for portrait.
// With nothing that small (some sites start above 360p), the smallest size there is; with no size known, the best.
const capped = (dim, max) => `bv*[${dim}<=${max}]+ba/b[${dim}<=${max}]/wv*[${dim}>0]+ba/w[${dim}>0]/bv*+ba/b`;
const best = 'bv*+ba/b';
// Lowest single file with a known size: TikTok's size-less "download" format is the watermarked one.
const worst = 'w[height>0][vcodec^=h264]/w[height>0]/w/wv*+ba'; // the last: picture and sound apart

// One TikTok version by format id, on any of its servers ("<id>-0", "<id>-1"; "play" has none): a file with sound as
// it is, a video-only one with the separate sound (`ba`), as HD merges them for some long videos.
const byId = (id) => `b[format_id^=${id}-]/b[format_id=${id}]/bv[format_id^=${id}-]+ba`;

// Bitrate in kbps. TikTok's own copy ("play") comes with no size or bitrate; the bt= in its link is the bitrate in 1024 bit/s.
const kbps = (f) => f.tbr || (Number(/[?&]bt=(\d+)/.exec(f.url || '')?.[1]) || 0) * 1.024;
// At the same resolution H.265 usually looks better than H.264 (as the Version "?" says): TikTok's HD, Normal and
// version list rank it first, as platforms.js's `-S res,vcodec:h265` does.
const codecRank = (f) => (/^(h265|hevc|hvc1|hev1|bytevc1)/i.test(f.vcodec || '') ? 2 : /^(h264|avc1)/i.test(f.vcodec || '') ? 1 : 0);

// The TikTok formats HD and Normal save. HD: what `best` picks in yt-dlp's order for platforms.js's
// `-S res,vcodec:h265`: the extractor's preference, the short side, H.265 before H.264, TikTok's quality, size, bitrate.
// Normal: the second-best quality: the best playable file with sound (or video-only, when there is a separate sound)
// one resolution step below HD's (H.265 first, then the higher bitrate) among those smaller than HD's file, else a
// lower step; none when HD's resolution is the only one (`lower` false) or no lower file is smaller. For the size
// estimate, More options > Version and Normal's download (platforms.js).
function tiktokPicks(formats) {
  const res = (f) => {
    const sides = [f.width, f.height].filter((n) => n > 0);
    return sides.length ? Math.min(...sides) : 0;
  };
  const size = (f) => f.filesize || f.filesize_approx || 0;
  const better = (a, b) =>
    (b.preference ?? -1) - (a.preference ?? -1) ||
    res(b) - res(a) ||
    codecRank(b) - codecRank(a) ||
    (b.quality ?? -1) - (a.quality ?? -1) ||
    size(b) - size(a) ||
    (b.tbr || 0) - (a.tbr || 0);
  const video = formats.filter((f) => f.vcodec && f.vcodec !== 'none').sort(better);
  const hd = video[0];
  const sound = formats.some((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'));
  const lower = video.filter((f) => ((f.acodec && f.acodec !== 'none') || sound) && !/^bytevc2/i.test(f.vcodec) && res(f) > 0 && res(f) < res(hd));
  const smaller = lower.filter((f) => !kbps(hd) || kbps(f) < kbps(hd)); // all copies are as long: a lower bitrate is a smaller file
  const step = Math.max(0, ...smaller.map(res));
  const normal = smaller.filter((f) => res(f) === step).sort((a, b) => codecRank(b) - codecRank(a) || kbps(b) - kbps(a))[0];
  return { hd, normal, lower: lower.length > 0 };
}

module.exports = { capped, best, worst, byId, kbps, codecRank, tiktokPicks };
