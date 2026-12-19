import { h, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { openFile } from '../lib/open-file.js';

const PENDING = { paused: 'Paused', interrupted: 'Interrupted' };
const android = document.documentElement.dataset.platform === 'android';

// "Today, 12:52", "Yesterday, 09:10", "Nov 28, 12:52" (this year) or "Nov 28, 2025, 12:52".
function dateText(ms) {
  const d = new Date(ms);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  const year = d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' };
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', ...year, hour: 'numeric', minute: '2-digit' });
}

// ["MP4 1080p", "14.8 MB", "Today, 12:52"] ("MP4 1080p, no sound" after Remove sound, ", no music" after Remove music), ["MP3", ...], ["Image", ...]
// or ["Slideshow, 9 images", ...]. Older entries may lack format or date.
function metaParts(item) {
  if (PENDING[item.status]) return [PENDING[item.status]];
  const noMusic = (item.music ?? item.opts?.music) ? ', no music' : '';
  const kind = item.format === 'image' ? (item.quality && item.quality !== 'Image' ? item.quality : 'Image') : item.format === 'slideshow' ? `Slideshow, ${item.quality}` : item.format === 'mp3' ? (item.quality || 'MP3') + noMusic : `MP4 ${item.quality || ''}`.trim() + (item.opts?.mute ? ', no sound' : noMusic); // item.music: what was done (older entries: what was asked)
  return [kind, item.size ? formatBytes(item.size) : '', item.date ? dateText(item.date) : ''].filter(Boolean);
}

// What stands in for a missing thumbnail: a picture of what was saved.
function placeholder(item) {
  const icon = item.format === 'mp3' ? 'music' : item.format === 'mp4' || !item.format ? 'movie' : item.quality === 'Profile picture' ? 'user' : 'photo';
  return h('span', { innerHTML: icons[icon] }).firstElementChild;
}

// Desktop serves cached thumbnails as vs-thumb://; Android gives a WebView file address. '' when none.
export const thumbSrc = (item) => (item.thumb ? window.api.thumbSrc?.(item.thumb) ?? `vs-thumb://t/${encodeURIComponent(item.thumb)}` : '');

function thumbnail(item) {
  const box = h('span', { className: 'history-thumb' });
  if (!item.thumb) return box.append(placeholder(item)), box;
  const img = h('img', { alt: '', loading: 'lazy' });
  img.src = thumbSrc(item);
  img.addEventListener('error', () => img.replaceWith(placeholder(item)));
  box.append(img);
  return box;
}

// A click or tap on a finished row's picture selects it (history.js removes the selected rows from the list together).
function selectable(box, select) {
  box.append(h('span', { className: 'history-check', innerHTML: icons.check }));
  box.addEventListener('click', (e) => (e.stopPropagation(), select()));
  if (!android) return void (box.title = 'Select');
  // A held picture opens no image menu and is not dragged.
  for (const type of ['contextmenu', 'dragstart']) box.addEventListener(type, (e) => e.preventDefault());
}

const iconButton = (icon, label, onclick, extra = '') =>
  h('button', { className: `btn btn-ghost btn-icon ${extra}`.trim(), type: 'button', innerHTML: icons[icon], ariaLabel: label, title: label, onclick });

// One history row. handlers: onResume, onDiscard, onRedownload, onMenu(item, button, meta), onSelect(item, li),
// selected (this row is). A finished row's name opens the file (its picture selects it); folder, open and "more"
// sit on the right.
export function historyRow(item, handlers) {
  const meta = h('span', { className: 'history-meta' }); // spans: the row's name area is a button
  if (item.missing) meta.append(h('span', { className: 'badge badge-warn', textContent: 'Missing file' }));
  // Each part stays on one line; the dots between them are drawn by components.css, which hides the one at a line break.
  for (const part of metaParts(item)) meta.append(h('span', { textContent: part }));

  const text = h('span', { className: 'history-text' }, h('span', { className: 'history-title', textContent: item.name, title: item.title || item.name, dir: 'auto' }), meta);
  const pending = !!PENDING[item.status];
  let main;
  let actions;
  if (pending) {
    main = h('div', { className: 'history-main' }, thumbnail(item), text);
    const button = (label, onclick) => h('button', { className: 'btn btn-ghost', type: 'button', textContent: label, onclick });
    // A paused download is the one paused in the progress block, whose Resume and Cancel act on it (a Resume
    // here would queue it a second time); an interrupted one (the app was closed) resumes from here.
    actions = item.status === 'interrupted' ? [button('Resume', () => handlers.onResume(item)), button('Remove', () => handlers.onDiscard(item.id))] : [];
  } else {
    // A missing file is aria-disabled, not disabled: a disabled button would swallow clicks on its picture.
    const open = () => !item.missing && openFile(item.file);
    main = h('button', { className: 'history-main', type: 'button', ariaDisabled: String(!!item.missing), tabIndex: item.missing ? -1 : 0, title: item.missing ? '' : `Open ${item.name}`, onclick: open }, thumbnail(item), text);
    const more = iconButton('more', 'More actions', () => handlers.onMenu(item, more, meta));
    actions = [
      iconButton('folder', 'Show in folder', () => window.api.showFile(item.file), 'history-inline'),
      iconButton('open', 'Open', () => openFile(item.file), 'history-inline'),
      more,
    ];
    actions[0].disabled = actions[1].disabled = !!item.missing;
    // A missing file: Re-download ("Save again" for a file on this device) in place of the two unusable icons.
    if (item.missing && item.url) {
      const again = /^file:/i.test(item.url) ? 'Save again' : 'Re-download';
      actions.splice(0, 2, iconButton('download', again, () => handlers.onRedownload(item), 'history-inline'));
    }
  }
  const li = h('li', { className: pending ? 'is-pending' : handlers.selected ? 'is-selected' : '' }, main, h('div', { className: 'history-actions' }, ...actions));
  if (!pending) selectable(main.firstElementChild, () => handlers.onSelect(item, li));
  return li;
}
