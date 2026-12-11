import { $ } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { range as clipRange } from './clip-inputs.js';
import { get as speedOf } from './speed-picker.js';
import { get as muted } from './mute-option.js';

let getState = () => null;

// "~53 MB" for a quality id (or 'mp3') of the loaded video, scaled to the clip when one is set; '' when
// unknown or no single video is loaded. The quality buttons show it for each quality.
export function forQuality(id) {
  const s = getState();
  const total = (muted() && s?.info?.sizes?.muted?.[id]) || s?.info?.sizes?.[id]; // Remove sound: without the audio
  if (!total) return '';
  let bytes = total;
  const { start, end } = clipRange();
  if ($('clip-on').checked && start != null && end > start && s.info.duration) bytes *= (end - start) / s.info.duration;
  bytes /= speedOf() || 1; // a faster file is shorter (a slower one longer)
  return `~${formatBytes(bytes, true)}`;
}

// The estimate for the chosen quality (or MP3), for the Download button.
export function text() {
  const s = getState();
  return s ? forQuality(s.format === 'mp3' ? 'mp3' : s.quality) : '';
}

// getState() returns { info, quality, format } or null when no single video is loaded;
// onChange runs when a choice that changes the size is edited.
export function init(state, onChange) {
  getState = state;
  for (const id of ['quality-options', 'clip-on', 'clip-start', 'clip-end', 'speed', 'mute']) {
    $(id).addEventListener('change', onChange);
    $(id).addEventListener('input', onChange);
  }
}
