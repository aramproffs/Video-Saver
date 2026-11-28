import { $ } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { parseTime } from '../lib/time.js';

const line = $('size-estimate');
let getState = () => null;

// "Estimated size: about 52.7 MB" for the chosen quality (or MP3), scaled to the clip when one is set.
export function update() {
  const s = getState();
  const total = s?.info?.sizes?.[s.format === 'mp3' ? 'mp3' : s.quality];
  if (!total) return (line.hidden = true);
  let bytes = total;
  const start = parseTime($('clip-start').value);
  const end = parseTime($('clip-end').value);
  if ($('clip-on').checked && start != null && end > start && s.info.duration) bytes *= (end - start) / s.info.duration;
  line.textContent = `Estimated size: about ${formatBytes(bytes)}`;
  line.hidden = false;
}

// getState() returns { info, quality, format } or null when no single video is loaded.
export function init(state) {
  getState = state;
  for (const id of ['quality-options', 'format-options', 'clip-on', 'clip-start', 'clip-end']) {
    $(id).addEventListener('change', update);
    $(id).addEventListener('input', update);
  }
}
