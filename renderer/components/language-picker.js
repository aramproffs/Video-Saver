import { $, h } from '../lib/dom.js';

// More options > Spoken language: a video with dubbed sound (YouTube) in one of its languages. Shown only for a single
// video that has more than one; the original for each new link. For its MP3 too.
const section = $('language-section');
const box = $('language');
let languages = []; // [{ code, label, original }], as downloader/languages.js lists them: what a download takes by itself first
let hidden = false;

const draw = () => (section.hidden = hidden || languages.length < 2);

export function reset(list) {
  languages = list || [];
  box.replaceChildren(...languages.map((l) => h('option', { value: l.code, textContent: l.label })));
  $('language-hint').textContent = `This video comes in ${languages.length} languages. Its size stays about the same.`;
  draw();
}

export function setHidden(value) {
  hidden = value;
  draw();
}

// '' for the first one, which needs no choosing.
export const get = () => (section.hidden || box.selectedIndex < 1 ? '' : box.value);
export const label = () => (get() ? languages[box.selectedIndex].label : '');
