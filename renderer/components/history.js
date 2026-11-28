import { $ } from '../lib/dom.js';
import * as search from './history-search.js';
import { historyRow } from './history-row.js';
import { chooseDelete } from './delete-dialog.js';
import { openRename } from './rename-dialog.js';

const list = $('history-list');
const empty = $('history-empty');
const clear = $('history-clear');
const tools = $('history-tools');
const menu = $('row-menu');

let items = [];
let handlers = {};
let menuItem = null; // { item, meta } the open menu acts on

clear.addEventListener('click', async () => render(await window.api.clearHistory()));

// handlers: onResume(id), onDiscard(id), onRedownload(id)
export function init(h) {
  handlers = h;
  search.init(draw);
  // Files can be moved or deleted while the app is in the background: re-check when it comes back.
  window.addEventListener('focus', async () => render((await window.api.getSettings()).history));
}

function openMenu(item, button, meta) {
  menuItem = { item, meta };
  $('menu-redownload').disabled = $('menu-copy').disabled = !item.url;
  $('menu-rename').disabled = item.missing || !item.file;
  menu.showPopover();
  const r = button.getBoundingClientRect();
  const below = r.bottom + menu.offsetHeight + 8 < innerHeight;
  menu.style.top = `${below ? r.bottom + 4 : r.top - menu.offsetHeight - 4}px`;
  menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
  (item.missing ? $('menu-redownload') : $('menu-rename')).focus();
}

let locked = false;

// While locked (PIN), the list area only shows the unlock prompt.
export function setLocked(value) {
  locked = value;
  draw();
}

function draw() {
  const shown = locked ? [] : search.filter(items);
  tools.hidden = clear.hidden = locked || items.length === 0;
  empty.hidden = locked || shown.length > 0;
  empty.textContent = items.length ? 'No matches.' : 'No downloads yet.';
  list.replaceChildren(...shown.map((item) => historyRow(item, { ...handlers, onMenu: openMenu })));
}

export function render(next) {
  items = next;
  draw();
}

$('menu-rename').addEventListener('click', () => {
  menu.hidePopover();
  openRename(menuItem.item, render);
});

$('menu-redownload').addEventListener('click', () => {
  menu.hidePopover();
  handlers.onRedownload(menuItem.item.id);
});

// "Copy link" confirms in the row itself for a moment.
$('menu-copy').addEventListener('click', async () => {
  menu.hidePopover();
  const { item, meta } = menuItem;
  await navigator.clipboard.writeText(item.url);
  const before = [...meta.childNodes];
  meta.replaceChildren('Copied');
  setTimeout(() => meta.replaceChildren(...before), 1500);
});

$('menu-delete').addEventListener('click', async () => {
  menu.hidePopover();
  const { item } = menuItem;
  const choice = await chooseDelete(item);
  if (!choice) return;
  const r = await window.api.deleteHistory(item.id, choice === 'file');
  if (r.ok) render(r.history);
});
