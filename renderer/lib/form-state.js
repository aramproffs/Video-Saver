import { $ } from './dom.js';

// The form's options as plain data, and back: a download waiting in Up next goes back into the form with its options
// (app.js), and those under More options are kept for the next links (more-options.js). Every choice, box and field in it,
// in the page's order, so Format comes before what it shows or hides.
// Not the link, and not the list's videos or a post's photos (those are picked by number: lib/range.js), nor what only looks
// at the video.
const APART = '#url-section, #extra-links, #playlist, #slides, #dock, #result, #queue, #words, #burn, .stage-moment, [hidden]';
const fields = (root) => [...root.querySelectorAll('input[id], input[name], select[id]')].filter((x) => !x.closest(APART));
const keyOf = (x) => (x.type === 'radio' ? `[name="${x.name}"][value="${x.value}"]` : `[id="${x.id}"]`);
const valueOf = (x) => (x.type === 'checkbox' || x.type === 'radio' ? x.checked : x.value);

const all = (list) => list.filter((x) => x.type !== 'radio' || x.checked).map((x) => [keyOf(x), valueOf(x)]);
export const snapshot = () => all(fields($('composer')));
// Those in one part of it that can be changed now.
export const read = (root) => all(fields(root).filter((x) => !x.disabled));

// What the video no longer offers is left as it is.
export function restore(saved) {
  // Subtitles were a format of their own in a list kept by an earlier version.
  const old = { '[name="format"][value="subs"]': ['[name="format"][value="mp3"]', '[name="audio-kind"][value="srt"]'], '[name="sub-kind"][value="txt"]': ['[name="audio-kind"][value="txt"]'] };
  const list = (saved || []).flatMap(([key, value]) => (old[key] || [key]).map((k) => [k, value]));
  for (const [key, value] of list) {
    const x = $('composer').querySelector(key);
    if (!x || x.disabled) continue;
    if (x.type === 'radio' || x.type === 'checkbox') {
      if (x.checked !== value) x.click();
    } else if (x.value !== value && (x.tagName !== 'SELECT' || [...x.options].some((o) => o.value === value))) {
      x.value = value;
      for (const type of ['input', 'change']) x.dispatchEvent(new Event(type, { bubbles: true }));
    }
  }
}
