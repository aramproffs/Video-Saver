import { $ } from '../lib/dom.js';

// More options > "Open in every player and editor", for videos on this device: the saved MP4 is H.264 with AAC sound.
// Hidden for links; off again for each new file. fits: the file is that already, so there is nothing to convert.
const section = $('everywhere-section');
const box = $('everywhere');
let fits = false;

export const get = () => !section.hidden && box.checked && !fits;
export const setHidden = (hidden) => (section.hidden = hidden);

// list: several files, some of which may be fine as they are.
export function reset(done = false, list = false) {
  fits = done;
  box.checked = false;
  box.disabled = done;
  $('everywhere-hint').textContent = done ? 'This video opens everywhere already.' : `Converted to H.264${list ? ' where it is needed' : ''}. It takes longer, and the file gets larger.`;
}
