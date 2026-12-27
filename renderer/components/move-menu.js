import { $, h, icons } from '../lib/dom.js';
import { openMenu, menuKeys } from '../lib/menu.js';
import { showToast } from './toast.js';

// "Move to folder…" (desktop), for one download or the selected ones: the folders used last, or another one
// (main/move-file.js). The list keeps track of the files.
const menu = $('move-menu');
menuKeys(menu);
const nameOf = (dir) => dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;
const folderOf = (file) => file.replace(/[\\/][^\\/]*$/, '');

// r: the place it opens at ({ right, top, bottom }). onMoved(history, button had the focus).
export async function askMove(items, r, onMoved) {
  const recent = await window.api.recentFolders().catch(() => []);
  const here = new Set(items.map((x) => folderOf(x.file).toLowerCase()));
  const others = recent.filter((d) => !(here.size === 1 && here.has(d.replace(/[\\/]+$/, '').toLowerCase())));
  const move = async (dir) => {
    menu.hidePopover();
    const slow = setTimeout(() => showToast(items.length > 1 ? `Moving ${items.length} files…` : 'Moving the file…'), 700); // another drive
    const x = await window.api.moveFiles(items.map((i) => i.id), dir).catch((e) => ({ ok: false, error: e.message }));
    clearTimeout(slow);
    if (!x.ok) return showToast(x.error);
    if (!x.history) return; // no folder was chosen
    onMoved(x.history);
    if (x.failed.length) showToast(`${x.moved ? `${x.moved} moved. ` : ''}${x.failed.length === 1 ? 'One file' : `${x.failed.length} files`} could not be moved. ${x.failed[0]}`, 'OK');
    else showToast(`${x.moved === 1 ? 'Moved' : `${x.moved} files moved`} to ${x.folder}.`);
  };
  const item = (label, path, dir) => h('button', { className: 'menu-item', type: 'button', title: path, onclick: () => move(dir) }, h('span', {}, label, ...(path ? [h('small', { textContent: path })] : [])));
  menu.replaceChildren(h('p', { className: 'menu-title', textContent: items.length > 1 ? `Move ${items.length} files to` : 'Move to' }), ...others.map((d) => item(nameOf(d), d, d)), ...(others.length ? [h('hr')] : []), item('Another folder…', '', undefined));
  for (const b of menu.querySelectorAll('.menu-item:has(small)')) b.insertAdjacentHTML('afterbegin', icons.folder);
  menu.showPopover(); // first: its size is known only then
  openMenu(menu, { ...r, right: r.left != null ? r.left + menu.offsetWidth : r.right });
}
