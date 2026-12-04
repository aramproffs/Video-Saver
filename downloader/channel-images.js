// A channel's profile picture and banner: YouTube channels (full-size images in yt-dlp's channel info)
// and TikTok profiles (picture only, from the profile's page data: TikTok profiles have no banner).
// Always the largest image there is, saved as "<channel> profile picture.png" / "<channel> banner.png" by ffmpeg
// (PNG: no second lossy encode).
const fs = require('fs');
const path = require('path');
const http = require('./http');
const { scopeOf } = require('./tiktok-page');
const { runFfmpeg } = require('./ffmpeg');
const { sanitize, unique } = require('./filename');

const LABEL = { avatar: 'Profile picture', banner: 'Banner' };

// From a YouTube channel's info: yt-dlp marks the full-size images *_uncropped. null for playlists.
function youtubeImages(raw) {
  const pick = (id) => (raw.thumbnails || []).find((t) => t.id === id)?.url || '';
  const avatar = pick('avatar_uncropped');
  const banner = pick('banner_uncropped');
  return avatar || banner ? { id: raw.channel_id || raw.id, name: raw.channel || raw.uploader || raw.id, avatar, banner } : null;
}

async function tiktokImages(url) {
  const user = new URL(url).pathname.match(/^\/@([^/]+)/)[1];
  const u = scopeOf(await http.text(`https://www.tiktok.com/@${user}`))['webapp.user-detail']?.userInfo?.user;
  return u?.avatarLarger ? { id: u.id || user, name: u.nickname || user, avatar: u.avatarLarger, banner: '' } : null;
}

// opts: { channelImage: 'avatar' | 'banner' }. Same shape as a video download.
function downloadChannelImage(c, opts, dir, onProgress) {
  const which = opts.channelImage;
  const ext = 'png';
  const url = c[which];
  if (!url) throw new Error(which === 'banner' ? 'This channel has no banner.' : 'This channel has no profile picture.');
  const base = unique(dir, `${sanitize(c.name) || c.id} ${LABEL[which].toLowerCase()}`, ext);
  const file = path.join(dir, `${base}.${ext}`);
  const raw = path.join(dir, `${base}.download`);
  let job = null;
  let stopped = false;
  onProgress({ percent: 0, stage: `Downloading ${LABEL[which].toLowerCase()}` });
  const promise = (async () => {
    await http.save(url, raw);
    if (stopped) throw Object.assign(new Error('Download canceled.'), { cancelled: true });
    job = runFfmpeg(['-i', raw, '-frames:v', '1'], { tmp: path.join(dir, `${base}.tmp.${ext}`), file, seconds: 0, error: `Could not save the ${LABEL[which].toLowerCase()}.` });
    await job.promise.finally(() => fs.rmSync(raw, { force: true }));
    onProgress({ percent: 1, stage: 'Finishing' });
    return { file, title: `${c.name} ${LABEL[which].toLowerCase()}`, platform: c.platform, format: 'image', quality: LABEL[which], note: '', clip: false };
  })();
  const cancel = () => ((stopped = true), job?.cancel());
  return { promise, cancel, pause: cancel, marker: base };
}

module.exports = { youtubeImages, tiktokImages, downloadChannelImage };
