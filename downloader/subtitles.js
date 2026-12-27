const fs = require('fs');
const path = require('path');

// Subtitle languages a video offers: its own subtitles, plus auto-generated captions in the spoken
// language (YouTube marks those "-orig"; the rest are machine translations and are left out). Chats and
// on-screen comments, which some sites list with them, are no subtitles.
function listSubtitles(raw) {
  const usable = ([code, tracks]) => code && !/^(live_chat|rechat|danmaku|comments)$/.test(code) && !(tracks?.length && tracks.every((t) => /^(json|xml)$/.test(t?.ext)));
  const manual = Object.entries(raw.subtitles || {}).filter(usable);
  const autoAll = Object.entries(raw.automatic_captions || {}).filter(usable);
  const orig = autoAll.filter(([code]) => code.endsWith('-orig'));
  const have = new Set(manual.map(([code]) => code));
  const auto = (orig.length ? orig : autoAll.filter(([code]) => !have.has(code))).slice(0, 20);
  const label = (code, tracks) => (tracks?.[0]?.name || code).replace(/\s*\(Original\)$/i, '');
  return [
    ...manual.map(([code, t]) => ({ code, auto: false, label: label(code, t) })),
    ...auto.map(([code, t]) => ({ code, auto: true, label: `${label(code, t)} (auto)` })),
  ];
}

// A list's subtitles are asked for by language ("en"), but a video may have its own only as a regional or named one
// ("en-US", "en-nP7-2PuUl7o"): that one then, instead of auto captions. have: what listSubtitles found for the video.
const CHINESE = { 'zh-Hans': /^zh(-Hans|-CN|-SG)?(-|$)/ };
function ownSubtitles(subs, have = []) {
  if (subs?.auto !== 'both') return subs;
  const own = have.filter((s) => !s.auto);
  const re = CHINESE[subs.code] || new RegExp(`^${subs.code}(-|$)`);
  const found = own.find((s) => s.code === subs.code) || own.find((s) => re.test(s.code));
  return found ? { ...subs, code: found.code, auto: false } : subs;
}

// subs: { code, auto: true | false | 'both', mode: 'srt' | 'embed' }. 'both' (playlists) takes the
// video's own subtitles and falls back to auto captions. A .srt lands next to the video as "<name>.<lang>.srt".
function subtitleArgs(subs) {
  const escaped = subs.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // --sub-langs takes a regex
  const kinds = subs.auto === 'both' ? ['--write-subs', '--write-auto-subs'] : [subs.auto ? '--write-auto-subs' : '--write-subs'];
  return [
    ...kinds,
    '--sub-langs', escaped,
    // yt-dlp puts them in no other containers than MP4, MKV and WebM.
    ...(subs.mode === 'embed' ? ['--embed-subs', '--remux-video', ['flv', 'f4v', 'avi', 'ts', 'mpg', 'mpeg', '3gp', 'ogv', 'wmv'].map((x) => `${x}>mkv`).join('/')] : ['--convert-subs', 'srt']),
  ];
}

// yt-dlp keeps the subtitle file it embedded when --write-subs is given; "Embed in video" should leave only the video.
function removeEmbeddedLeftovers(file, code) {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file));
  try {
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(`${base}.${code}.`) && /^(vtt|srt|ttml|srv\d|json3)$/.test(name.slice(`${base}.${code}.`.length))) fs.rmSync(path.join(dir, name), { force: true });
    }
  } catch {}
}

module.exports = { listSubtitles, ownSubtitles, subtitleArgs, removeEmbeddedLeftovers };
