// What an MP3 says about itself, for players: its title, always; with `more` (Settings > Creator and cover in MP3s) also
// the artist, the album when the site names one, and the video's thumbnail as its cover picture. Written by ffmpeg into
// the finished file, whose sound is copied. tags: { title, artist, album }.
const fs = require('fs');
const http = require('./http');
const { runFfmpeg } = require('./ffmpeg');

const FAILED = 'Could not write the details of this MP3.';

// The tags of a video read by yt-dlp. A music site or YouTube may name the track and its artists; TikTok's track is the
// post's music, which need not be what is heard. "Name - Topic" is YouTube's channel for an artist's music.
function tagsOf(raw, key, title, channel) {
  const track = key === 'tiktok' ? {} : raw;
  const artists = Array.isArray(track.artists) ? track.artists.filter(Boolean).join(', ') : track.artist;
  return { title: track.track || title || '', artist: artists || (channel || '').replace(/ - Topic$/, ''), album: (track.track && track.album) || '' };
}

// The tags for a download: what was typed in the form (opts.tags: { title, artist, more, box }), else what the site says. box
// (Settings > Creator box for videos saved as audio): off, only a sound (of a sound page or a music site) gets more than its title.
function chosenTags(tags = {}, typed = {}, sound = false) {
  const more = typed.more !== false && (typed.box !== false || sound);
  return { more, title: typed.title || tags.title || '', artist: more ? typed.artist ?? tags.artist ?? '' : '', album: more ? tags.album || '' : '' };
}

const metaArgs = ({ title, artist, album }) => ['-id3v2_version', '3', ...Object.entries({ title, artist, album }).flatMap(([k, v]) => (v ? ['-metadata', `${k}=${v}`] : []))];
// A picture (ffmpeg's input number n) as the cover, a JPEG at most 1280 wide. (No -frames:v 1: it ends the sound with the
// picture's one frame.)
const coverArgs = (n) => ['-map', `${n}:v:0`, '-c:v', 'mjpeg', '-q:v', '3', '-vf', "scale='min(1280,iw)':-2", '-pix_fmt', 'yuvj420p', '-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Cover', '-metadata:s:v', 'comment=Cover (front)'];

// Writes the tags into `file` (or into `out`). cover: the picture's link; one that cannot be loaded or read is left out.
// Resolves whether the cover asked for is in it.
function addTags(file, tags, { cover = '', out = file } = {}) {
  const stem = file.slice(0, file.lastIndexOf('.'));
  const picture = `${stem}.file-tmp.cover`; // no picture's ending: ffmpeg would take a "%d" in the name for a numbered series
  const stopped = new AbortController();
  const canceled = () => Object.assign(new Error('Download canceled.'), { cancelled: true });
  let step = null;
  const write = (args) => {
    if (stopped.signal.aborted) throw canceled();
    step = runFfmpeg(['-i', file, ...args, '-c:a', 'copy', ...metaArgs(tags)], { tmp: `${stem}.file-tmp.mp3`, file: out, seconds: 0, error: FAILED });
    return step.promise;
  };
  const promise = (async () => {
    try {
      if (cover) {
        try {
          await http.save(cover, picture, undefined, stopped.signal, 20000);
          await write(['-i', picture, '-map', '0:a:0', ...coverArgs(1)]);
          return true;
        } catch (e) {
          if (e.cancelled || stopped.signal.aborted) throw canceled();
        }
      }
      await write(['-map', '0:a:0', '-map', '0:v?', '-c:v', 'copy']);
      return !cover;
    } finally {
      try {
        fs.rmSync(picture, { force: true });
      } catch {} // locked: the cleanup of a canceled download removes it
    }
  })();
  const cancel = () => {
    stopped.abort();
    step?.cancel();
  };
  return { promise, cancel };
}

module.exports = { tagsOf, chosenTags, metaArgs, coverArgs, addTags };
