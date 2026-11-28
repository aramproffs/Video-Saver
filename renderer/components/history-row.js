import { h } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';

const PENDING = { paused: 'Paused', interrupted: 'Interrupted' };
const MORE = '<svg class="icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.5" cy="8" r="1.25"/></svg>';

// "MP4 1080p, 28 nov. 2026 12:52" or "MP3, ...". Older entries may lack format or date.
function metaText(item) {
  if (PENDING[item.status]) return PENDING[item.status];
  const kind = item.format === 'mp3' ? item.quality || 'MP3' : `MP4 ${item.quality || ''}`.trim();
  const date = item.date ? new Date(item.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  return [kind, item.size ? formatBytes(item.size) : '', date].filter(Boolean).join(', ');
}

// One history row. handlers: onResume, onDiscard, onMenu(item, button).
export function historyRow(item, handlers) {
  const button = (label, onclick, disabled = false) => h('button', { className: 'btn btn-ghost', type: 'button', textContent: label, disabled, onclick });
  const thumb = h('img', { className: 'history-thumb', alt: '', loading: 'lazy' });
  // Desktop serves cached thumbnails as vs-thumb://; Android gives a WebView file address.
  if (item.thumb) thumb.src = window.api.thumbSrc?.(item.thumb) ?? `vs-thumb://t/${encodeURIComponent(item.thumb)}`;
  thumb.addEventListener('error', () => thumb.removeAttribute('src'));

  const meta = h('p', { className: 'history-meta' });
  if (item.missing) meta.append(h('span', { className: 'badge badge-warn', textContent: 'Missing file' }));
  meta.append(metaText(item));

  let actions;
  if (PENDING[item.status]) {
    actions = [button('Resume', () => handlers.onResume(item.id)), button('Remove', () => handlers.onDiscard(item.id))];
  } else {
    const more = h('button', { className: 'btn btn-ghost btn-icon', type: 'button', innerHTML: MORE, ariaLabel: 'More actions', title: 'More actions' });
    more.addEventListener('click', () => handlers.onMenu(item, more, meta));
    actions = [button('Show in folder', () => window.api.showFile(item.file), item.missing), button('Open', () => window.api.openFile(item.file), item.missing), more];
  }

  return h(
    'li',
    {},
    thumb,
    h('div', { className: 'history-text' }, h('p', { className: 'history-title', textContent: item.name, title: item.title || item.name, dir: 'auto' }), meta),
    h('div', { className: 'history-actions' }, ...actions)
  );
}
