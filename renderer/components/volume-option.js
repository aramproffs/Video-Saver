import { $ } from '../lib/dom.js';

// More options > "Same volume for all MP3s" (downloader/loudness.js), where several MP3s are saved together; remembered (sameVolume).
const section = $('loud-section');
const box = $('loud');

export const get = () => !section.hidden && box.checked;
export const setHidden = (hidden) => (section.hidden = hidden);

export function init(prefs) {
  const hint = () => ($('loud-hint').hidden = !box.checked);
  box.checked = prefs.sameVolume;
  hint();
  box.addEventListener('change', () => {
    hint();
    prefs.sameVolume = box.checked; // "Save 4 as MP3" in the history follows it
    window.api.setPrefs({ sameVolume: box.checked }).catch(() => {});
  });
}
