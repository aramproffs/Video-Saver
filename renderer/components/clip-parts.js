import { $, h, icons } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

// More options > Download a clip > Add another part: several parts of one video in one download, each a file of its own or
// all one video. The clip bar and the Start and End fields are the chosen part's (clip-inputs.js); the others show on the bar
// with their numbers. With one part there is only the button.
const root = $('parts');
const list = $('parts-list');
const add = $('parts-add');
const join = $('parts-join');
const others = $('clip-others');
const kept = $('parts-state'); // the parts as text, for Up next
const MOST = 20;
let parts = []; // [{ start, end }] in seconds; none while there is only the one in the fields
let at = 0; // the chosen one
let clip = {}; // { range(), set(start, end), check(): whether the fields hold a clip, format(seconds), max(): the video's length, changed() }

export const init = (handlers) => (clip = handlers);
export const all = () => (parts.length > 1 ? parts : []);
export const joined = () => !join.hidden && join.querySelector(':checked').value === 'one';

const long = (s) => (s < 60 ? `${Math.round(s * 10) / 10} s` : formatDuration(s));
export function draw(hidden = root.hidden) {
  const many = parts.length > 1;
  root.hidden = hidden;
  list.hidden = !many;
  join.hidden = hidden || !many;
  add.hidden = parts.length >= MOST;
  kept.value = many ? JSON.stringify([parts, at]) : '';
  const max = clip.max();
  others.replaceChildren(
    ...(many && max && !hidden ? parts : []).map((p, i) => {
      const block = h('i', { className: i === at ? 'is-chosen' : '', textContent: i + 1 });
      Object.assign(block.style, { left: `${(100 * p.start) / max}%`, width: `${(100 * Math.max(0, p.end - p.start)) / max}%` });
      return block;
    })
  );
  if (!many) return void list.replaceChildren();
  const row = (p, i) => {
    const times = `${clip.format(p.start)} to ${clip.format(p.end)}`;
    return h(
      'li',
      { className: i === at ? 'is-chosen' : '' },
      h('button', { className: 'part', type: 'button', ariaPressed: String(i === at), title: 'Change this part', onclick: () => choose(i) }, h('b', { textContent: i + 1 }), h('span', { textContent: times }), h('small', { textContent: p.end > p.start ? long(p.end - p.start) : '' })),
      h('button', { className: 'btn btn-ghost btn-icon', type: 'button', innerHTML: icons.x, title: 'Remove', ariaLabel: `Remove part ${i + 1}, ${times}`, onclick: () => remove(i) })
    );
  };
  // Only what changed, so that a button that has the focus keeps it while the times change under it.
  const fresh = parts.map(row);
  fresh.forEach((li, i) => (list.children[i] && list.children[i].textContent === li.textContent && list.children[i].className === li.className ? null : list.children[i] ? list.children[i].replaceWith(li) : list.append(li)));
  while (list.children.length > parts.length) list.lastChild.remove();
}

// The fields or the bar changed: the chosen part follows, while they hold a time that can be read.
export function follow() {
  if (parts.length < 2) return;
  const { start, end } = clip.range();
  if (start != null && end != null) parts[at] = { start, end };
  draw();
}

function choose(i) {
  at = i;
  clip.set(parts[i].start, parts[i].end);
  draw();
  list.children[i]?.querySelector('.part').focus();
}

function remove(i) {
  parts.splice(i, 1);
  at = Math.min(i < at ? at - 1 : at, parts.length - 1);
  const p = parts[at];
  if (parts.length < 2) parts = [];
  clip.set(p.start, p.end);
  draw();
  clip.changed();
  (list.children[at]?.querySelector('.part') || add).focus();
}

// A new part as long as the last one, right after it, or in the first gap there is.
add.addEventListener('click', () => {
  if (!clip.check()) return;
  const { start, end } = clip.range();
  if (parts.length < 2) (parts = [{ start, end }]), (at = 0);
  const max = clip.max() || Infinity;
  const last = parts.at(-1);
  const length = Math.max(1, Math.min(last.end - last.start, 30));
  let from = last.end;
  if (from >= max - 0.5) {
    const taken = [...parts].sort((a, b) => a.start - b.start);
    from = 0;
    for (const p of taken) if (p.start - from < 1) from = Math.max(from, p.end);
    if (from >= max - 0.5) from = 0;
  }
  parts.push({ start: from, end: Math.min(max, from + length) });
  at = parts.length - 1;
  clip.set(parts[at].start, parts[at].end);
  draw();
  clip.changed();
  if (document.documentElement.dataset.platform !== 'android') $('clip-start').focus();
});

export function reset() {
  parts = [];
  at = 0;
  join.querySelector('[value="files"]').checked = true;
  draw(true);
}
// The first part that cannot be saved is chosen, so that its fields show why.
export function focusOn(i) {
  if (i !== at) choose(i);
}
kept.addEventListener('change', () => {
  try {
    const [saved, chosen] = JSON.parse(kept.value);
    if (!Array.isArray(saved) || saved.length < 2) return;
    parts = saved.slice(0, MOST).map(({ start, end }) => ({ start: Number(start) || 0, end: Number(end) || 0 }));
    at = Math.min(Math.max(0, Number(chosen) || 0), parts.length - 1);
    clip.set(parts[at].start, parts[at].end);
    draw();
  } catch {} // nothing kept
});
export const setWord = (mp3) => ($('parts-one').textContent = mp3 ? 'One MP3' : 'One video');
