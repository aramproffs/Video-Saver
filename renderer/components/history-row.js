import { h, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';

const PENDING = { paused: 'Paused', interrupted: 'Interrupted' };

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

// ["MP4 1080p", "14.8 MB", "Today, 12:52"] ("MP4 1080p, no sound" after Remove sound), ["MP3", ...], ["Image", ...]
// or ["Slideshow, 9 images", ...]. Older entries may lack format or date.
function metaParts(item) {
  if (PENDING[item.status]) return [PENDING[item.status]];
  const kind = item.format === 'image' ? (item.quality && item.quality !== 'Image' ? item.quality : 'Image') : item.format === 'slideshow' ? `Slideshow, ${item.quality}` : item.format === 'mp3' ? item.quality || 'MP3' : `MP4 ${item.quality || ''}`.trim() + (item.opts?.mute ? ', no sound' : '');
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

const iconButton = (icon, label, onclick, extra = '') =>
  h('button', { className: `btn btn-ghost btn-icon ${extra}`.trim(), type: 'button', innerHTML: icons[icon], ariaLabel: label, title: label, onclick });

// One history row. handlers: onResume, onDiscard, onMenu(item, button, meta).
// A finished row's thumbnail and name open the file; folder, open and "more" sit on the right.
export function historyRow(item, handlers) {
  const meta = h('span', { className: 'history-meta' }); // spans: the row's name area is a button
  if (item.missing) meta.append(h('span', { className: 'badge badge-warn', textContent: 'Missing file' }));
  // Each part stays on one line; the dot sticks to the part before it, so a line never starts with one.
  metaParts(item).forEach((part, i, all) => meta.append(h('span', { textContent: part }), i < all.length - 1 ? ' · ' : ''));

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
    main = h('button', { className: 'history-main', type: 'button', disabled: item.missing, title: item.missing ? '' : `Open ${item.name}`, onclick: () => window.api.openFile(item.file) }, thumbnail(item), text);
    const more = iconButton('more', 'More actions', () => handlers.onMenu(item, more, meta));
    actions = [
      iconButton('folder', 'Show in folder', () => window.api.showFile(item.file), 'history-inline'),
      iconButton('open', 'Open', () => window.api.openFile(item.file), 'history-inline'),
      more,
    ];
    actions[0].disabled = actions[1].disabled = !!item.missing;
  }
  return h('li', { className: pending ? 'is-pending' : '' }, main, h('div', { className: 'history-actions' }, ...actions));
}
