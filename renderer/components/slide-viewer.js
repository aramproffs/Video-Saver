import { $, h, icons } from '../lib/dom.js';

// A photo of a post, large, before it is picked (slide-picker.js): the arrow keys and buttons go to the others, the box
// picks it. Esc, the cross or a click outside closes it.
const dialog = $('slide-view');
const stage = $('slide-view-stage');
const pick = $('slide-view-pick');
let inputs = []; // the grid's boxes
let urls = [];
let nameOf = () => '';
let at = 0;

function show(i) {
  if (!urls[i]) return;
  at = i;
  const img = h('img', { src: urls[i], alt: nameOf(i) });
  img.addEventListener('error', () => stage.replaceChildren(h('p', { className: 'hint', textContent: 'This picture could not be loaded.' })));
  stage.replaceChildren(img);
  $('slide-view-title').textContent = `${nameOf(i)} of ${urls.length}`;
  $('slide-view-before').disabled = i === 0;
  $('slide-view-after').disabled = i === urls.length - 1;
  pick.checked = inputs[i].checked;
}

export function open(i, list, names) {
  ({ urls, inputs } = list);
  nameOf = names;
  dialog.showModal();
  show(i);
  dialog.focus();
}

pick.addEventListener('change', () => {
  inputs[at].checked = pick.checked;
  inputs[at].dispatchEvent(new Event('change', { bubbles: true }));
});
$('slide-view-before').addEventListener('click', () => show(at - 1));
$('slide-view-after').addEventListener('click', () => show(at + 1));
$('slide-view-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  show(at + by);
});
dialog.addEventListener('close', () => {
  stage.replaceChildren();
  inputs[at]?.focus();
});
dialog.addEventListener('click', (e) => {
  const r = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
});
$('slide-view-close').innerHTML = icons.x;
