import { $ } from '../lib/dom.js';
import * as search from './history-search.js';
import { historyRow } from './history-row.js';
import { chooseDelete } from './delete-dialog.js';
import { openRename } from './rename-dialog.js';
import { confirmAction } from './confirm-dialog.js';
import { showToast } from './toast.js';

const list = $('history-list');
const empty = $('history-empty');
const emptyText = $('history-empty-text');
const reset = $('history-reset');
const clear = $('history-clear');
const tools = $('history-tools');
const menu = $('row-menu');
const android = document.documentElement.dataset.platform === 'android';

let items = [];
let handlers = {};
let menuItem = null; // { item, meta } the open menu acts on

// Clearing always asks first, then offers Undo for 8 s. Unfinished downloads (Resume) stay.
const finished = () => items.filter((h) => h.status === 'done');
clear.addEventListener('click', async () => {
  const n = finished().length;
  const message = `This removes ${n} ${n === 1 ? 'entry' : 'entries'}. Your downloaded files are not deleted.`;
  if (!(await confirmAction({ title: 'Clear all history?', message, confirm: 'Clear history' }))) return;
  render(await window.api.clearHistory());
  showToast('History cleared.', 'Undo', async () => {
    render(await window.api.undoClearHistory());
    if (!clear.hidden) clear.focus();
  });
});

// handlers: onResume(item), onDiscard(id), onRedownload(item)
export function init(h) {
  handlers = h;
  search.init(draw);
  // "No downloads match": one click back to the whole list.
  reset.addEventListener('click', () => {
    search.reset();
    draw();
    $('history-search').focus();
  });
  // Files can be moved or deleted while the app is in the background: re-check when it comes back.
  window.addEventListener('focus', async () => render((await window.api.getSettings()).history));
}

function openMenu(item, button, meta) {
  menuItem = { item, meta, button };
  // A narrow row has no room for the folder and open icons: they are in this menu instead.
  const narrow = !button.parentElement.querySelector('.history-inline')?.checkVisibility();
  $('menu-open').hidden = $('menu-folder').hidden = !narrow;
  $('menu-open').disabled = $('menu-folder').disabled = !!item.missing;
  $('menu-redownload').disabled = $('menu-copy').disabled = !item.url;
  $('menu-rename').disabled = item.missing || !item.file;
  menu.showPopover();
  const r = button.getBoundingClientRect();
  const below = r.bottom + menu.offsetHeight + 8 < innerHeight;
  menu.style.top = `${below ? r.bottom + 4 : r.top - menu.offsetHeight - 4}px`;
  menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
  menu.querySelector('.menu-item:not([hidden]):not(:disabled)')?.focus();
}

let locked = false;

// While locked (PIN), no list and no empty state: only the unlock prompt (history-lock.js), unless it is hidden.
export function setLocked(value) {
  locked = value;
  draw();
}

// Search and filters only once there is something to look through (or while one is set).
const TOOLS_FROM = 5;

function draw() {
  const shown = locked ? [] : search.filter(items);
  clear.hidden = locked || !finished().length;
  tools.hidden = locked || (items.length < TOOLS_FROM && !search.active());
  empty.hidden = locked || shown.length > 0;
  const q = search.query();
  emptyText.textContent = !items.length ? 'No downloads yet.' : q ? `No downloads match "${q}".` : 'No downloads match these filters.';
  reset.hidden = !items.length;
  list.replaceChildren(...shown.map((item) => historyRow(item, { ...handlers, onMenu: openMenu })));
}

// The list is rebuilt only when it changed (the focus re-check usually returns the same list), or on a
// new day ("Today" becomes "Yesterday").
let drawn = '';
export function render(next) {
  items = next;
  const key = new Date().toDateString() + JSON.stringify(next);
  if (key === drawn) return;
  drawn = key;
  draw();
}

$('menu-rename').addEventListener('click', () => {
  menu.hidePopover();
  openRename(menuItem.item, render);
});

$('menu-open').addEventListener('click', () => {
  menu.hidePopover();
  window.api.openFile(menuItem.item.file);
});

$('menu-folder').addEventListener('click', () => {
  menu.hidePopover();
  window.api.showFile(menuItem.item.file);
});

$('menu-redownload').addEventListener('click', () => {
  menu.hidePopover();
  handlers.onRedownload(menuItem.item);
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

// The choice in the dialog is the confirmation: removing only the entry offers Undo for 8 s, and on desktop
// a deleted file goes to the Recycle Bin (or trash). Android deletes it for good, so it asks once more there.
$('menu-delete').addEventListener('click', async () => {
  menu.hidePopover();
  const { item, button } = menuItem;
  const choice = await chooseDelete(item);
  if (!choice || (choice === 'file' && android && !(await confirmFile(item, button)))) return button.focus();
  const r = await window.api.deleteHistory(item.id, choice === 'file');
  if (!r.ok) return showToast(r.error);
  render(r.history);
  if (choice === 'entry') showToast('Removed from history.', 'Undo', async () => render(await window.api.undoDeleteHistory()));
  else if (!android) showToast(/Win/i.test(navigator.platform) ? 'Moved to the Recycle Bin.' : 'Moved to the trash.');
});

function confirmFile(item, returnTo) {
  return confirmAction({ title: 'Delete this file?', message: `"${item.name}" will be deleted from your phone.`, confirm: 'Delete file', returnTo });
}
