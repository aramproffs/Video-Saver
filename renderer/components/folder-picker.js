import { $, h, icons } from '../lib/dom.js';
import { openMenu, menuKeys } from '../lib/menu.js';

const path = $('folder-path');
const name = $('folder-name');
const button = $('change-folder');
const settingsPath = $('settings-folder-path');
const settingsButton = $('settings-folder-change');
const menu = $('folder-menu');

// The save folder shows in the form (once a link has loaded) and in Settings > Accessibility.
function show(dir) {
  for (const p of [path, settingsPath]) {
    p.title = dir;
    p.replaceChildren(h('bdi', { textContent: dir }));
  }
  // Next to the file name there is room for the folder's own name only (components.css).
  name.textContent = dir.split(/[\\/]/).filter(Boolean).pop() || dir;
  name.title = dir;
}

export const current = () => path.title;

function picked(dir) {
  if (!dir) return;
  show(dir);
  button.dispatchEvent(new Event('change', { bubbles: true })); // clears a "Save folder" error
}
const change = async () => picked(await window.api.chooseFolder());

// The form's Change (desktop): the folders used last, or the system's folder window at once when there is no other one.
let closed = 0; // when the menu closed: the press on Change that closed it does not open it again
menu.addEventListener('beforetoggle', (e) => e.newState === 'closed' && (closed = performance.now()));
async function choose(e) {
  if (e.detail && performance.now() - closed < 400) return;
  const recent = (await window.api.recentFolders?.().catch(() => [])) || [];
  if (recent.length < 2) return change();
  const item = (label, note, onclick) => h('button', { className: 'menu-item', type: 'button', onclick: () => (menu.hidePopover(), onclick()) }, h('span', {}, label, ...(note ? [h('small', { textContent: note, title: note })] : [])));
  const items = recent.map((dir, i) => {
    const row = item(dir.split(/[\\/]/).filter(Boolean).pop() || dir, dir, async () => i && picked(await window.api.useFolder(dir)));
    if (!i) row.insertAdjacentHTML('beforeend', icons.check), (row.ariaCurrent = 'true');
    return row;
  });
  menu.replaceChildren(...items, h('hr'), item('Choose another folder…', '', change));
  openMenu(menu, button.closest('.folder-row').getBoundingClientRect());
}
menuKeys(menu);

export function init(dir) {
  show(dir);
  button.addEventListener('click', choose);
  settingsButton.addEventListener('click', change);
  const open = $('settings-folder-open');
  open.hidden = !window.api.openFolder;
  open.addEventListener('click', () => window.api.openFolder());
}

export function setDisabled(disabled) {
  button.disabled = settingsButton.disabled = disabled;
}
