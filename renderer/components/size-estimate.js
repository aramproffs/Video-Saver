import { $ } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { range as clipRange, length as clipLength, count as clipParts, gif } from './clip-inputs.js';
import { share as cropShare, get as cropped } from './crop-option.js';
import { read as subtitles } from './subtitle-options.js';
import { get as everywhere } from './everywhere-option.js';
import { get as speedOf } from './speed-picker.js';
import { get as muted } from './mute-option.js';
import { get as musicRemoved } from './music-option.js';

let getState = () => null;

// Bytes per second of the sound a speed change or Remove music writes (AAC 192 kbps) and yt-dlp's clip encode writes (AAC, about 128 kbps).
const SPEED_SOUND = 24000;
const CLIP_SOUND = 16000;

// "~53 MB" for a quality id (or 'mp3', a TikTok version's id, 'sharpen' or 'sharpen20') of the loaded video; '' when
// unknown or no single video is loaded. The quality and version buttons show it for each. A clip and a speed change are
// re-encoded (speed-args.js), so their picture is sized by the downloader's estimate of that encode (sizes.js
// encodedBytes: p12 a clip, p20 a speed change, s Sharpened's), which needs fewer bits per second the faster it plays;
// their sound is the AAC that encode writes. Crop or turn and subtitles in the picture are encoded like a clip, a cropped one
// for the part of the picture that is kept. Remove sound leaves the sound out; Remove music writes it again as AAC.
export function forQuality(id) {
  const s = getState();
  if (!s?.info) return '';
  const seconds = s.info.duration || 0;
  const { start, end } = clipRange();
  const parts = clipParts() > 1 && clipLength() > 0; // several parts: all of them together
  const clip = $('clip-on').checked && seconds > 0 && (parts || (start != null && end > start && !(start === 0 && end >= seconds))); // the whole video is not cut (clip-inputs.js)
  const part = parts && clip ? clipLength() / seconds : clip ? Math.max(0, Math.min(end, seconds) - start) / seconds : 1; // an End past the video's counts as its end
  const area = cropShare();
  const redrawn = !!cropped() || subtitles()?.mode === 'burn';
  const speed = speedOf() || 1;
  const mute = muted();
  // MP3 at 192 kbps: its length alone decides; an MP3 file at normal speed is copied (mp3copy: its own size),
  // unless its music is removed.
  if (id === 'mp3') return show((((speed === 1 && !musicRemoved() && s.info.sizes?.mp3copy) || s.info.sizes?.mp3 || 0) * part) / speed);
  // A GIF: its pixels (480 on the longer side, 12 pictures a second) at what a filmed one takes.
  if (gif() && clip) return show(480 * 480 * Math.min(s.info.ratio || 9 / 16, 1 / (s.info.ratio || 16 / 9)) * 12 * 0.7 * area * ((seconds * part) / speed));
  const versions = s.info.versions; // More options > Version (TikTok)
  const v = (id === 'sharpen' || id === 'sharpen20' ? versions?.[id] : versions?.versions.find((x) => x.id === id)) || s.info.sizes?.[id]; // a file's Sharpened: its sizes
  if (!v) return '';
  const length = (seconds * part) / speed; // of the saved file
  const sound = mute ? 0 : speed !== 1 || musicRemoved() ? SPEED_SOUND * length : clip ? CLIP_SOUND * length : v.audio;
  // Sharpened: one encode (a clip's too); a clip at another speed is encoded twice, sized as the last one. Without
  // either, the picture as TikTok or the site sends it.
  const picture = v.s != null ? v.s * area * part * speed ** -0.5 : speed !== 1 ? v.p20 * area * part * speed ** -0.5 : clip || redrawn ? v.p12 * area * part : everywhere() && s.info.recode && v.p12 ? v.p12 : v.size - v.audio;
  return picture > 0 ? show(picture + sound) : ''; // an unknown picture size is no estimate
}

const show = (bytes) => (bytes > 0 ? `~${formatBytes(bytes, true)}` : '');

// The estimate for the chosen quality or version (or MP3), for the Download button.
export function text() {
  const s = getState();
  return s ? forQuality(s.format === 'mp3' ? 'mp3' : s.quality) : '';
}

// getState() returns { info, quality (or the picked version's id), format } or null when no single video is loaded;
// onChange runs when a choice that changes the size is edited.
export function init(state, onChange) {
  getState = state;
  for (const id of ['quality-options', 'version-options', 'clip-on', 'clip-start', 'clip-end', 'speed', 'mute', 'music', 'clip-kind-options', 'everywhere', 'subs-section']) {
    $(id).addEventListener('change', onChange);
    $(id).addEventListener('input', onChange);
  }
}
