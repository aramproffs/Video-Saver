// yt-dlp format selectors. `dim` is the short side: height for landscape, width for portrait.
// With nothing that small (some sites start above 360p), the smallest size there is; with no size known, the best.
const capped = (dim, max) => `bv*[${dim}<=${max}]+ba/b[${dim}<=${max}]/wv*[${dim}>0]+ba/w[${dim}>0]/bv*+ba/b`;
const best = 'bv*+ba/b';
// Lowest single file with a known size: TikTok's size-less "download" format is the watermarked one.
const worst = 'w[height>0][vcodec^=h264]/w[height>0]/w';

module.exports = { capped, best, worst };
