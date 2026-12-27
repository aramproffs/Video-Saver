const { blank } = require('./filename');

// Readable TikTok names. A post's description often ends in a run of hashtags (cut off with "..." in
// yt-dlp's flat lists); they are dropped from the name shown and from the file name. A "#" right after
// a letter or digit ("C#") is not a hashtag, unless it follows another one ("#fyp#viral"); nor is a number ("We are #1").
const TRAILING_TAGS = /(?:\s*(?<![\p{L}\p{N}_])(?:#(?!\d+\p{P}*(?:\s|#|$))[^\s#]+)+)+(?:\s*(?:\.\.\.|…))?\s*$/u;
const TRAILING_SEP = /[\s|·•,:;\-–—]+$/u;

// '' for one without words, or with none that can be seen.
const tiktokTitle = (text) => {
  const title = (text || '').replace(TRAILING_TAGS, '').replace(TRAILING_SEP, '').trim();
  return blank(title) ? '' : title;
};

// The other names a file can get (Settings > Miscellaneous > File names, pref nameStyle): "Channel - Title" and "2026-12-14 - Title" (the
// day it was posted). '' where the site gives no channel or day, or the title names the channel already.
const NAMED = /^(Video|Photos?|Story) by /; // the app's own title for an untitled post
function namesOf(title, channel, day) {
  const who = (channel || '').trim().replace(/ - Topic$/, ''); // YouTube's channel for an artist's music
  const has = !who || NAMED.test(title) || title.toLowerCase().startsWith(`${who.toLowerCase()} - `);
  return { channel: title && !has ? `${who} - ${title}` : '', date: title && day ? `${day} - ${title}` : '' };
}
// "20261214" (yt-dlp) or seconds since 1970 (the sites' own pages) as "2026-12-14", '' for anything else.
function dayOf(value) {
  const m = /^(\d{4})(\d\d)(\d\d)$/.exec(value || '');
  if (m) return m.slice(1).join('-');
  const s = Number(value);
  return s > 1e8 && s < 1e11 ? new Date(s * 1000).toISOString().slice(0, 10) : '';
}

module.exports = { tiktokTitle, namesOf, dayOf };
