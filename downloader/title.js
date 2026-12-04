// Readable TikTok names. A post's description often ends in a run of hashtags (cut off with "..." in
// yt-dlp's flat lists); they are dropped from the name shown and from the file name. A "#" right after
// a letter or digit ("C#") is not a hashtag.
const TRAILING_TAGS = /(?:\s*(?<![\p{L}\p{N}_])#[^\s#]+)+(?:\s*(?:\.\.\.|…))?\s*$/u;
const TRAILING_SEP = /[\s|·•,:;\-–—]+$/u;

const tiktokTitle = (text) => (text || '').replace(TRAILING_TAGS, '').replace(TRAILING_SEP, '').trim();

module.exports = { tiktokTitle };
