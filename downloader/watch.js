// "Watch it before you download": which of a site's own files the app plays, a small one, without saving it. The same file
// gives the form its pictures (Crop or turn, subtitles in the picture) and "Listen" its 5 seconds.
// { video, sound: a file of its own or null, heard: what ffmpeg reads the sound from }, each { url, headers, type }; video is
// null where nothing plays in a page (only streams in pieces). spoken: the same for each language of a video with dubbed sound.

// yt-dlp gives a file's cookies as they were set ("a=b; Domain=.x.com; Path=/; Secure; c=\"d=\"; ..."): their names and
// values, without the quotes it puts around some, which TikTok refuses.
const plain = (value) => (/^".*"$/.test(value) ? value.slice(1, -1).replace(/\\([0-3][0-7]{2}|.)/g, (_all, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)) : value);
const cookieOf = (text) =>
  (text || '').split(/;\s*/).filter((p) => p.includes('=') && !/^(domain|path|expires|max-age|samesite|version|comment)=/i.test(p)).map((p) => `${p.slice(0, p.indexOf('='))}=${plain(p.slice(p.indexOf('=') + 1))}`).join('; ');

const PLAYS = /^(avc1|avc3|h264|vp0?[89]|av01|av1)/i;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', opus: 'audio/ogg', ogg: 'audio/ogg', aac: 'audio/aac' };

function watchSources(raw, key, languages = []) {
  const sees = (f) => f.vcodec !== 'none', hears = (f) => f.acodec !== 'none';
  let all = (raw.formats || []).filter((f) => /^https?:/.test(f.url || '') && f.format_note !== 'storyboard' && !f.has_drm);
  // TikTok's "audio" is the post's music, not what the video says (index.js: mp3Args): only where there is no other sound.
  if (key === 'tiktok' && all.some((f) => f.format_id !== 'audio' && hears(f))) all = all.filter((f) => f.format_id !== 'audio');
  const of = (f) => ({ url: f.url, headers: { ...f.http_headers, ...(cookieOf(f.cookies) && { Cookie: cookieOf(f.cookies) }) }, type: TYPES[f.ext] || '' });
  const files = all.filter((f) => /^https?$/.test(f.protocol || 'https') && TYPES[f.ext]);
  const short = (f) => Math.min(f.width || f.height || 0, f.height || f.width || 0);
  // The smallest from 360 lines up, else the largest below; one whose codec the site does not name comes last.
  const near = (list) => {
    const usable = list.filter((f) => !f.vcodec || PLAYS.test(f.vcodec)).sort((a, b) => !a.vcodec - !b.vcodec || short(a) - short(b) || (a.tbr || 0) - (b.tbr || 0));
    return usable.find((f) => short(f) >= 360) || usable.at(-1);
  };
  const quiet = (list) => [...list].sort((a, b) => (b.language_preference ?? -1) - (a.language_preference ?? -1) || (a.abr || a.tbr || 0) - (b.abr || b.tbr || 0));
  const both = near(files.filter((f) => sees(f) && hears(f)));
  const sounds = quiet(files.filter((f) => !sees(f) && hears(f)));
  const silent = near(files.filter((f) => sees(f) && !hears(f)));
  const alone = both ? null : silent;
  const apart = quiet(all.filter((f) => !sees(f) && hears(f)));
  const heard = apart[0] || both || all.find((f) => sees(f) && hears(f));
  const video = both || alone;
  const spoken = {};
  for (const { code } of languages) {
    const [own, playable] = [apart, sounds].map((list) => list.find((f) => f.language === code));
    if (own) spoken[code] = { video: silent && playable ? of(silent) : null, sound: playable ? of(playable) : null, heard: of(own) };
  }
  return { spoken, video: video ? of(video) : null, sound: alone && sounds[0] ? of(sounds[0]) : null, heard: heard ? of(heard) : null };
}

// ffmpeg's input for one of them.
const inputOf = ({ url, headers = {} }) => [...(Object.keys(headers).length ? ['-headers', Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')] : []), '-rw_timeout', '20000000', '-i', url];

module.exports = { watchSources, inputOf, cookieOf };
