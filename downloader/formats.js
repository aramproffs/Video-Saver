// yt-dlp format selectors. `dim` is the short side: height for landscape, width for portrait.
const capped = (dim, max) => `bv*[${dim}<=${max}]+ba/b[${dim}<=${max}]`;
const best = 'bv*+ba/b';
// Lowest single file with a known size: TikTok's size-less "download" format is the watermarked one.
const worst = 'w[height>0][vcodec^=h264]/w[height>0]/w';

module.exports = { capped, best, worst };
