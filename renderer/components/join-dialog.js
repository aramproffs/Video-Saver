import { $, h, icons } from '../lib/dom.js';

// "Join 3 into one video": asks for their order and the name. Resolves { items, name } or null.
const dialog = $('join-dialog');
const list = $('join-list');
const name = $('join-name');
let items = [];
let answer = () => {};

const stem = (item) => item.name.replace(/\.[^.]+$/, '');
// What their names share, without the number that tells them apart: "Our first boat, part 1", "... part 2" is "Our first boat". Two
// emojis may share their first half, which goes too.
function shared() {
  const names = items.map(stem);
  let n = 0;
  while (names.every((x) => x[n] && x[n] === names[0][n])) n++;
  const same = names[0].slice(0, n).replace(/[\uD800-\uDBFF]$/, '').replace(/[\s,.;:_(\[#-]*(part|pt|deel|teil|parte|partie|del|episode|ep)?[\s.#_-]*$/i, '').trim();
  return same.length >= 4 ? `${same} (joined)` : `${names[0]} (joined)`;
}

function draw(focus) {
  const move = (i, by) => {
    items.splice(i + by, 0, items.splice(i, 1)[0]);
    draw([i + by, by]);
  };
  const button = (icon, label, i, by) => h('button', { className: 'btn btn-ghost btn-icon', type: 'button', innerHTML: icons[icon], title: label, ariaLabel: `${label}: ${items[i].name}`, disabled: !items[i + by], onclick: () => move(i, by) });
  list.replaceChildren(...items.map((x, i) => h('li', {}, h('span', { className: 'join-name', textContent: x.name, title: x.name, dir: 'auto' }), button('up', 'Move up', i, -1), button('down', 'Move down', i, 1))));
  if (!focus) return;
  const buttons = [...list.children[focus[0]].querySelectorAll('button')];
  (buttons[focus[1] < 0 ? 0 : 1].disabled ? buttons.find((b) => !b.disabled) : buttons[focus[1] < 0 ? 0 : 1]).focus();
}

export function askJoin(chosen) {
  items = [...chosen].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  $('join-title').textContent = `Join ${items.length} into one video`;
  name.value = shared();
  draw();
  dialog.showModal();
  dialog.querySelector('[type="submit"]').focus();
  return new Promise((resolve) => (answer = resolve));
}

const close = (value) => (dialog.close(), answer(value));
$('join-form').addEventListener('submit', (e) => {
  e.preventDefault();
  close({ items, name: name.value.trim() });
});
$('join-cancel').addEventListener('click', () => close(null));
dialog.addEventListener('cancel', (e) => {
  e.preventDefault(); // Esc
  close(null);
});
dialog.addEventListener('click', (e) => {
  const r = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) close(null);
});
