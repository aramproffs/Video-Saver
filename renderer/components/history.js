import { $, h } from '../lib/dom.js';
import * as search from './history-search.js';
import { historyRow } from './history-row.js';
import { chooseDelete } from './delete-dialog.js';
import { openRename } from './rename-dialog.js';
import { confirmAction } from './confirm-dialog.js';
import { showToast } from './toast.js';
import { openFile } from '../lib/open-file.js';
import { SEND, sendFile } from '../lib/send-file.js';
import * as menus from '../lib/menu.js';
import { showHistory } from './wide-layout.js';
import * as player from './player.js';

const list = $('history-list');
const empty = $('history-empty');
const emptyText = $('history-empty-text');
const reset = $('history-reset');
const clear = $('history-clear');
const unselect = $('history-unselect');
const deleteFiles = $('history-delete');
const tools = $('history-tools');
const sort = $('history-sort');
// The order sits next to Clear history, or with the filters on a phone, whose heading has no room for it.
const phone = matchMedia('(max-width: 600px)');
const placeSort = () => (phone.matches ? tools.append(sort) : unselect.before(sort));
const menu = $('row-menu');
const android = document.documentElement.dataset.platform === 'android';
const mac = /Mac/i.test(navigator.platform);
const BIN = /Win/i.test(navigator.platform) ? 'the Recycle Bin' : 'the trash';

let items = [];
let handlers = {};
let menuItem = null; // { item, meta } the open menu acts on
const selected = new Set(); // ids of the finished rows picked by their picture (history-row.js)
let lastPicked = ''; // the row picked last: Shift+click picks every row from it on
let shownRows = []; // every row the search leaves, in the list's order
let pickable = []; // ids of all finished rows the search leaves, in the list's order (also those not drawn yet)

const entries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
// While rows are selected, Clear history becomes "Remove 2 from list" (those rows only, the files stay), with
// Cancel and Delete files next to it.
function setClearLabel() {
  clear.textContent = selected.size ? `Remove ${selected.size} from list` : 'Clear history';
  unselect.hidden = deleteFiles.hidden = !selected.size || clear.hidden;
  sort.hidden = tools.hidden || (selected.size > 0 && !phone.matches);
}
function mark() {
  for (const [li, { item }] of rows) li.classList.toggle('is-selected', selected.has(item.id));
  setClearLabel();
}
function toggle(item, range) {
  const [from, to] = [pickable.indexOf(lastPicked), pickable.indexOf(item.id)].sort((a, b) => a - b);
  if (range && from >= 0) for (const id of pickable.slice(from, to + 1)) selected.add(id);
  else if (!selected.delete(item.id)) selected.add(item.id);
  lastPicked = item.id;
  mark();
}
// Ctrl+A picks every row, unless a text field or another part of the page has the keys.
window.addEventListener('keydown', (e) => {
  if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey || !(e.key.toLowerCase() === 'a' || (e.code === 'KeyA' && !/^[a-z]$/i.test(e.key)))) return;
  const at = document.activeElement;
  if (at?.matches('input, textarea, select') || document.querySelector('dialog[open], :popover-open')) return;
  if (!selected.size && at !== document.body && !at?.closest('.history')) return;
  if (!pickable.length || !list.checkVisibility()) return; // a playlist may be in its place (wide-layout.js)
  e.preventDefault();
  for (const id of pickable) selected.add(id);
  mark();
});

// Cancel (or Esc) unselects every row; focus goes to the first row that was selected when Cancel had it.
function unselectAll() {
  const first = list.querySelector('li.is-selected .history-main');
  const refocus = document.activeElement === unselect;
  selected.clear();
  lastPicked = '';
  mark();
  if (refocus) first?.focus();
}
unselect.addEventListener('click', unselectAll);
// Esc is left to what has it first: a text field (Esc clears the link), a dialog, Settings or the row menu.
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !selected.size || e.defaultPrevented) return;
  if (e.target.matches?.('input, textarea, select') || document.querySelector('dialog[open], :popover-open')) return;
  unselectAll();
});

// Clearing (or removing the selected rows) always asks first, then offers Undo for 8 s. Unfinished downloads
// (Resume) stay. The files are kept.
const finished = () => items.filter((h) => h.status === 'done');
clear.addEventListener('click', async () => {
  const ids = [...selected];
  const n = ids.length || finished().length;
  const message = `This removes ${entries(n)}${ids.length ? ' from your history' : ''}. Your downloaded files are not deleted.`;
  const ask = ids.length ? { title: `Remove ${n === 1 ? 'the selected entry' : `${n} selected entries`} from the list?`, confirm: 'Remove' } : { title: 'Clear all history?', confirm: 'Clear history' };
  if (!(await confirmAction({ ...ask, message }))) return;
  render(await window.api.clearHistory(ids.length ? ids : undefined));
  showToast(ids.length ? `${n === 1 ? 'Entry' : entries(n)} removed.` : 'History cleared.', 'Undo', async () => {
    render(await window.api.undoClearHistory());
    if (!clear.hidden) clear.focus();
  });
});

// "Delete files": the selected rows' files too, to the Recycle Bin (or trash) on a computer, for good on a phone. A
// row whose file cannot be deleted stays selected.
deleteFiles.addEventListener('click', deleteSelected);
async function deleteSelected() {
  const chosen = items.filter((x) => selected.has(x.id));
  const n = chosen.filter((x) => !x.missing).length;
  const files = `${n} ${n === 1 ? 'file' : 'files'}`;
  const gone = chosen.length - n;
  const message = `${n ? (android ? `${files} will be deleted from your phone.` : `${files} will be moved to ${BIN}.`) : ''}${gone ? ` ${gone === 1 ? 'One file is' : `${gone} files are`} missing already and only ${gone === 1 ? 'leaves' : 'leave'} the list.` : ''}`.trim();
  if (!(await confirmAction({ title: `Delete ${chosen.length === 1 ? 'the selected download' : `${chosen.length} selected downloads`}?`, message, confirm: 'Delete files' }))) return;
  deleteFiles.disabled = clear.disabled = true;
  const failed = [];
  let list;
  for (const item of chosen) {
    const r = await window.api.deleteHistory(item.id, true).catch((e) => ({ ok: false, error: e.message }));
    if (r.ok) list = r.history;
    else failed.push(r.error);
  }
  deleteFiles.disabled = clear.disabled = false;
  if (list) render(list);
  const done = chosen.length - failed.length;
  if (failed.length) showToast(`${failed.length} of ${chosen.length} could not be deleted. ${failed[0]}`, 'OK');
  else showToast(android ? `${done === 1 ? 'Download' : `${done} downloads`} deleted.` : `${done === 1 ? 'Download' : `${done} downloads`} moved to ${BIN}.`);
}

// handlers: onResume(item), onDiscard(id), onRedownload(item), onChoose(item), onRenamed(old file, new file)
export function init(h) {
  handlers = h;
  player.init(h);
  placeSort();
  phone.addEventListener('change', () => (placeSort(), setClearLabel()));
  search.init(() => {
    drawnRows = 0;
    draw();
  });
  sort.addEventListener('change', () => (list.closest('.history').scrollTop = 0));
  // "No downloads match": one click back to the whole list.
  reset.addEventListener('click', () => {
    search.reset();
    draw();
    $('history-search').focus();
  });
  // Files can be moved or deleted while the app is in the background: re-check when it comes back.
  window.addEventListener('focus', async () => render((await window.api.getSettings()).history));
}

// "Save downloads to history" (Settings): the first-start text must not promise what it does not do.
let saving = true;
export function setSaving(value) {
  if (value === saving) return;
  saving = value;
  draw();
}

// Ctrl+F: the search box, also with too few entries to show it by itself.
export function focusSearch() {
  if (locked || !items.length) return;
  showHistory();
  tools.hidden = false;
  $('history-search').focus();
  $('history-search').select();
}

// Keys on a row (its name, picture or buttons have the focus), as in a file manager: F2, Delete and Ctrl+C.
const rows = new Map(); // a finished row's <li>: { item, meta, button: its "More actions" }
list.addEventListener('keydown', (e) => {
  const row = rows.get(e.target.closest('li'));
  if (!row) return;
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
  const copy = (mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'c' || e.code === 'KeyC');
  // Space on a row's name plays it here, instead of pressing that button, which opens the file.
  if (plain && e.key === ' ' && !android && e.target.matches('.history-main')) {
    e.preventDefault();
    if (!row.item.missing) playHere(row.item);
    return;
  }
  const act = plain && e.key === 'F2' ? 'menu-rename' : plain && (e.key === 'Delete' || (mac && e.key === 'Backspace')) ? 'menu-delete' : copy && !android && !String(getSelection()) ? 'menu-send' : '';
  if (!act) return;
  e.preventDefault();
  if (act === 'menu-delete' && selected.has(row.item.id)) return deleteSelected();
  setMenu(row);
  if (!$(act).disabled) $(act).click();
});

// Right-click (a long press on a phone): the row's menu where the pointer is. It opens once the button or finger is up:
// letting go of it would close the menu again.
let down = false;
for (const type of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(type, () => (down = type === 'pointerdown'), true);
list.addEventListener('contextmenu', (e) => {
  const row = rows.get(e.target.closest('li'));
  if (!row || (android && e.target.closest('.history-thumb'))) return; // a held picture opens nothing (history-row.js)
  e.preventDefault();
  const keyboard = e.button !== 2 && !android; // the menu key: at the row's button
  const open = () => openMenu(row.item, row.button, row.meta, keyboard ? null : { x: e.clientX, y: e.clientY });
  if (!down) return open();
  const up = () => {
    for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, up);
    setTimeout(open);
  };
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, up);
});

// The finished rows whose file is there, as the list shows them: what the player's arrows go through.
const playHere = (item) => player.play(item, shownRows.filter((h) => h.status === 'done' && !h.missing));

// Which menu items apply to a row.
function setMenu({ item, meta, button }) {
  menuItem = { item, meta, button };
  $('menu-send').disabled = !!item.missing || !item.file;
  $('menu-open').disabled = $('menu-folder').disabled = $('menu-play').disabled = $('menu-edit').disabled = !!item.missing;
  $('menu-play').hidden = android;
  $('menu-play').firstElementChild.textContent = /^(image|slideshow)$/.test(item.format) ? 'View here' : 'Play here';
  $('menu-edit').hidden = item.format === 'slideshow'; // a folder of images
  $('menu-find').hidden = !item.missing || (android && item.format === 'slideshow');
  const local = /^file:/i.test(item.url || ''); // a file on this device: its file: link is no link to paste
  $('menu-redownload').disabled = !item.url;
  $('menu-again').disabled = $('menu-copy').disabled = $('menu-page').disabled = !item.url || local;
  $('menu-redownload').firstElementChild.textContent = local ? 'Save again' : 'Re-download';
  $('menu-rename').disabled = item.missing || !item.file || (android && item.format === 'slideshow'); // Android cannot rename an image folder
}

// at: the pointer, for a right-click; else it opens at the row's button.
function openMenu(item, button, meta, at) {
  setMenu({ item, meta, button });
  // A narrow row has no room for the folder and open icons: they are in this menu instead.
  const narrow = !button.parentElement.querySelector('.history-inline')?.checkVisibility();
  $('menu-open').hidden = $('menu-folder').hidden = !narrow && !at;
  menu.showPopover(); // first: its width is known only then
  menus.openMenu(menu, at ? { right: at.x + menu.offsetWidth, top: at.y, bottom: at.y - 4 } : button.getBoundingClientRect());
}
menus.menuKeys(menu);

let locked = false;

// While locked (PIN), no list and no empty state: only the unlock prompt (history-lock.js), unless it is hidden.
export function setLocked(value) {
  locked = value;
  draw();
}

// Search and filters only once there is something to look through (or while one is set).
const TOOLS_FROM = 5;

function draw() {
  const shown = (shownRows = locked ? [] : search.arrange(search.filter(items)));
  pickable = shown.filter((h) => h.status === 'done').map((h) => h.id);
  // A selected row that is gone, unfinished or hidden by the search is no longer selected.
  for (const id of selected) if (!shown.some((h) => h.id === id && h.status === 'done')) selected.delete(id);
  clear.hidden = locked || !finished().length;
  tools.hidden = locked || (items.length < TOOLS_FROM && !search.active());
  setClearLabel();
  empty.hidden = locked || shown.length > 0;
  const q = search.query();
  $('history-first').hidden = items.length > 0;
  empty.classList.toggle('is-first', !items.length);
  emptyText.textContent = !items.length ? (saving ? 'Finished downloads appear here, ready to open, rename or save again.' : 'Downloads are not kept here while "Save downloads to history" is off in Settings.') : q ? `No downloads match "${q}".` : 'No downloads match these filters.';
  reset.hidden = !items.length;
  const rowHandlers = { ...handlers, onMenu: openMenu, onSelect: toggle, byDay: search.byDay() };
  rows.clear();
  list.replaceChildren();
  // As many as were drawn before (a refresh must not jump back up), the others while scrolling down.
  const before = Math.max(PAGE, drawnRows);
  drawnRows = 0;
  addRows = (count) => {
    const next = shown.slice(drawnRows, drawnRows + count);
    list.append(
      ...next.flatMap((item, i) => {
        const li = historyRow(item, { ...rowHandlers, selected: selected.has(item.id) });
        if (item.status === 'done') rows.set(li, { item, meta: li.querySelector('.history-meta'), button: li.querySelector('.history-actions > :last-child') });
        const group = search.groupOf(item);
        const last = shown[drawnRows + i - 1];
        return !group || (last && search.groupOf(last) === group) ? [li] : [h('li', { className: 'history-day' }, h('h3', { textContent: group })), li];
      })
    );
    drawnRows += next.length;
    end.hidden = drawnRows >= shown.length;
  };
  addRows(before);
}

// Up to 500 rows: drawn a page at a time, the next one when the end of the list comes near.
const PAGE = 60;
let drawnRows = 0;
let addRows = () => {};
const end = $('history-end');
const watch = new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) return;
  addRows(PAGE);
  // Still in view (a tall window): it reports only changes, so it is watched anew.
  watch.unobserve(end);
  watch.observe(end);
}, { rootMargin: '600px' });
watch.observe(end);

// The list is rebuilt only when it changed (the focus re-check usually returns the same list), or on a
// new day ("Today" becomes "Yesterday").
let drawn = '';
export function render(next) {
  items = next;
  const key = new Date().toDateString() + JSON.stringify(next);
  if (key === drawn) return;
  drawn = key;
  draw();
  handlers.onChanged?.();
}

$('menu-rename').addEventListener('click', () => {
  menu.hidePopover();
  const { id, file } = menuItem.item;
  openRename(menuItem.item, (list) => {
    render(list);
    handlers.onRenamed(file, list.find((h) => h.id === id)?.file);
  });
});

$('menu-open').addEventListener('click', () => {
  menu.hidePopover();
  openFile(menuItem.item.file);
});

$('menu-play').addEventListener('click', () => {
  menu.hidePopover();
  playHere(menuItem.item);
});

$('menu-edit').addEventListener('click', () => {
  menu.hidePopover();
  handlers.onEdit(menuItem.item);
});

// A file that was moved or renamed outside the app: its row points to it again.
$('menu-find').addEventListener('click', async () => {
  menu.hidePopover();
  const { item, button } = menuItem;
  const r = await window.api.locateFile(item.id).catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) return showToast(r.error);
  if (!r.history) return button.focus(); // canceled
  render(r.history);
  showToast('Found. This download works again.');
});

$('menu-send').firstElementChild.textContent = SEND;
$('menu-send').lastElementChild.textContent = mac ? 'Cmd+C' : 'Ctrl+C';
$('menu-send').addEventListener('click', () => {
  menu.hidePopover();
  sendFile(menuItem.item.file);
});

$('menu-folder').addEventListener('click', () => {
  menu.hidePopover();
  window.api.showFile(menuItem.item.file);
});

$('menu-redownload').addEventListener('click', () => {
  menu.hidePopover();
  handlers.onRedownload(menuItem.item);
});

$('menu-again').addEventListener('click', () => {
  menu.hidePopover();
  handlers.onChoose(menuItem.item);
});

$('menu-page').addEventListener('click', () => {
  menu.hidePopover();
  window.api.openPage(menuItem.item.id);
});

// "Copy link" confirms in the row itself for a moment.
$('menu-copy').addEventListener('click', async () => {
  menu.hidePopover();
  const { item, meta } = menuItem;
  try {
    await navigator.clipboard.writeText(item.url);
  } catch {
    return showToast('The link could not be copied. Try again.');
  }
  if (meta.dataset.copied) return; // copied again while it still says so
  meta.dataset.copied = '1';
  const before = [...meta.childNodes];
  meta.replaceChildren('Copied');
  setTimeout(() => (meta.replaceChildren(...before), delete meta.dataset.copied), 1500);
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
  else if (!android) showToast(`Moved to ${BIN}.`);
});

function confirmFile(item, returnTo) {
  return confirmAction({ title: 'Delete this file?', message: `"${item.name}" will be deleted from your phone.`, confirm: 'Delete file', returnTo });
}
