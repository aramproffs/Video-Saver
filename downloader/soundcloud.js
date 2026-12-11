// SoundCloud lists: yt-dlp lists a set's tracks without names or artwork (most only by number), so they
// come from SoundCloud's public oEmbed, 8 tracks at a time. A track it does not describe (its owner blocks
// embedding) gets the list's picture, and "Track <n>" for a name that is only its number.
const http = require('./http');

// oEmbed knows api.soundcloud.com track links, not the api-v2 ones yt-dlp lists.
const linkOf = (url) => url.replace(/^https:\/\/api-v2\.soundcloud\.com\/tracks\//, 'https://api.soundcloud.com/tracks/');

async function describe(entry) {
  const r = await http.json(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(linkOf(entry.url))}`, { referer: 'https://soundcloud.com/' }).catch(() => null);
  if (!r?.title) return;
  const by = ` by ${r.author_name}`; // its title is "<track> by <artist>"
  entry.title = r.author_name && r.title.endsWith(by) ? r.title.slice(0, -by.length) : r.title;
  entry.thumbnail = (r.thumbnail_url || '').replace('-t500x500.', '-t300x300.'); // a smaller size for the list
}

// `offset`: the list position before the first entry (a later page).
async function withArtwork(entries, cover, offset = 0) {
  const todo = entries.filter((e) => !e.thumbnail);
  for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map(describe));
  entries.forEach((e, i) => {
    e.thumbnail ||= cover;
    if (e.title === e.id) e.title = `Track ${offset + i + 1}`;
  });
  return entries;
}

module.exports = { withArtwork };
