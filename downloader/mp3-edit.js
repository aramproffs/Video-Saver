// "MP3 details…" in Recent downloads: what a saved MP3 says about itself, read and changed. Its sound is copied, and
// whatever else is written in it stays. Shared with Android, which works on a copy (mobile/web/android-api.js).
const { runFfmpeg, probe, frame } = require('./ffmpeg');
const { coverArgs } = require('./mp3-tags');

const UNREADABLE = 'This MP3 could not be read.';

// { title, artist, album, cover: its picture as a data: URL, or '' }.
async function readDetails(file) {
  const text = await probe(file);
  const streams = text.search(/^\s*Stream #/m);
  if (!/ Audio: /.test(text) || streams < 0) throw new Error(UNREADABLE);
  const head = text.slice(0, streams);
  const of = (key) => head.match(new RegExp(`^ {4}${key}\\s*: (.*)$`, 'mi'))?.[1].trim() || '';
  const cover = / Video: /.test(text) ? await frame(file, ['-i', file, '-map', '0:v:0', '-frames:v', '1', '-vf', "scale=w='min(600,iw)':h=-2", '-q:v', '3']) : '';
  return { title: of('title'), artist: of('artist'), album: of('album'), cover };
}

// picture: an image file for its cover, '' to leave it. An emptied field leaves the file.
function writeDetails(file, { title, artist, album }, picture = '') {
  const said = Object.entries({ title, artist, album }).flatMap(([k, v]) => ['-metadata', `${k}=${v || ''}`]);
  const cover = picture ? ['-map', '0:a:0', ...coverArgs(1)] : ['-map', '0:a:0', '-map', '0:v?', '-c:v', 'copy'];
  return runFfmpeg(['-i', file, ...(picture ? ['-i', picture] : []), ...cover, '-c:a', 'copy', '-id3v2_version', '3', ...said], { tmp: file.replace(/\.mp3$/i, '.file-tmp.mp3'), file, seconds: 0, error: 'The details of this MP3 could not be written. It may be open in another app.' }).promise;
}

module.exports = { readDetails, writeDetails };
