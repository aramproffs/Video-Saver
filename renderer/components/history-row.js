import { h, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { formatDuration } from '../lib/time.js';
import { openFile, showFile } from '../lib/open-file.js';
import { dragOut } from '../lib/send-file.js';

const PENDING = { paused: 'Paused', interrupted: 'Interrupted' };
const android = document.documentElement.dataset.platform === 'android';

const daysAgo = (ms) => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);

// The heading an entry goes under (history.js): "Today", "Yesterday", "Last 7 days", then its month ("November",
// "November 2025").
export function dayGroup({ date }) {
  if (!date) return 'Older';
  const days = daysAgo(date);
  if (days < 1) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return 'Last 7 days';
  const d = new Date(date);
  const year = d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' };
  return d.toLocaleString(undefined, { month: 'long', ...year });
}

// "12:52" today and yesterday (the heading says the day), "Nov 28, 12:52" (this year) or "Nov 28, 2025, 12:52"; in a list
// that is not by day "Today, 12:52". A narrow list leaves the time after a day out (.history-time); the tooltip has it.
function datePart(ms, byDay) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (daysAgo(ms) < 2 && byDay) return h('span', { textContent: time });
  const year = d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' };
  const day = daysAgo(ms) < 2 ? dayGroup({ date: ms }) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...year });
  return h('span', { title: `${day}, ${time}` }, day, h('span', { className: 'history-time', textContent: `, ${time}` }));
}

// The site first ("YouTube"), then ["MP4 1080p", "14.8 MB", "12:52"] ("MP4 1080p, no sound" after Remove sound, ", no music" after Remove music), ["MP3", ...], ["Image", ...]
// or ["Slideshow, 9 images", ...]. Older entries may lack format or date.
// byChannel: found by who made it, which is then named after the site. Each part has a class: the pictures view leaves some out.
function metaParts(item, byDay, byChannel) {
  const part = (what, ...text) => text.some(Boolean) && h('span', { className: `m-${what}` }, ...text);
  if (PENDING[item.status]) return [part('state', PENDING[item.status])];
  const noMusic = (item.music ?? item.opts?.music) ? ', no music' : '';
  const kind = item.format === 'subs' ? item.quality || 'Subtitles' : item.format === 'image' ? (item.quality && item.quality !== 'Image' ? item.quality : 'Image') : item.format === 'slideshow' ? `Slideshow, ${item.quality}` : item.format === 'mp3' ? (item.quality || 'MP3') + noMusic : `MP4 ${item.quality || ''}`.trim() + (item.opts?.mute ? ', no sound' : noMusic); // item.music: what was done (older entries: what was asked)
  const site = item.platform === 'File' ? 'Your file' : item.platform;
  return [part('site', [site, byChannel && item.channel].filter(Boolean).join(', ')), part('kind', ...(/^MP4 /.test(kind) ? [h('span', { textContent: 'MP4' }), ' '] : []), h('span', { textContent: kind.replace(/^MP4 /, '') })), part('size', item.size ? formatBytes(item.size) : ''), item.date && datePart(item.date, byDay)].filter(Boolean);
}

// In the corner of its picture (pictures view): how long it plays, else what it is.
const cornerOf = (item) => (item.length ? formatDuration(item.length) : { mp3: 'MP3', image: item.quality?.startsWith('GIF') ? 'GIF' : 'Image', slideshow: item.quality, subs: 'Text' }[item.format] || '');

// What stands in for a missing thumbnail: a picture of what was saved.
function placeholder(item) {
  const icon = item.format === 'subs' ? 'text' : item.format === 'mp3' ? 'music' : item.format === 'mp4' || !item.format ? 'movie' : item.quality === 'Profile picture' ? 'user' : 'photo';
  return h('span', { innerHTML: icons[icon] }).firstElementChild;
}

// Desktop serves cached thumbnails as vs-thumb://; Android gives a WebView file address. '' when none.
export const thumbSrc = (item) => (item.thumb ? window.api.thumbSrc?.(item.thumb) ?? `vs-thumb://t/${encodeURIComponent(item.thumb)}` : '');

function thumbnail(item) {
  const box = h('span', { className: 'history-thumb' });
  if (cornerOf(item)) box.append(h('span', { className: 'history-length', textContent: cornerOf(item) }));
  if (!item.thumb) return box.append(placeholder(item)), box;
  const img = h('img', { alt: '', loading: 'lazy' });
  img.src = thumbSrc(item);
  img.addEventListener('error', () => img.replaceWith(placeholder(item)));
  box.append(img);
  return box;
}

// A click or tap on a finished row's picture, or above or below it (historyRow), selects it (history.js removes the selected rows
// from the list together).
function selectable(box, select) {
  box.append(h('span', { className: 'history-check', innerHTML: icons.check }));
  box.addEventListener('click', (e) => (e.stopPropagation(), select(e.shiftKey)));
  if (!android) return void (box.title = 'Select');
  // A held picture opens no image menu and is not dragged.
  for (const type of ['contextmenu', 'dragstart']) box.addEventListener(type, (e) => e.preventDefault());
}

// Recent downloads as pictures (desktop): rest the pointer on a video's, and it plays there without sound. Also with the
// system's animations off: nothing moves unless it is pointed at.
function moving(box, item, pictures) {
  let timer, video = null;
  const stop = () => {
    clearTimeout(timer);
    video?.removeAttribute('src');
    video?.load(); // lets go of the file
    video?.remove();
    video = null;
  };
  box.addEventListener('pointerenter', () => {
    if (!pictures()) return;
    stop();
    timer = setTimeout(() => {
      const el = (video = h('video', { muted: true, loop: true, className: 'history-moving', src: `vs-media://h/${item.id}/0` }));
      // From a little way in: many start with a black picture. One the app cannot play stays a picture.
      el.addEventListener('loadedmetadata', () => (el.videoWidth ? (el.currentTime = Math.min(el.duration / 10, 30)) : stop()), { once: true });
      el.addEventListener('playing', () => el.classList.add('is-on'), { once: true });
      el.addEventListener('error', () => video === el && stop());
      box.append(el);
      el.play().catch(() => {});
    }, 350);
  });
  box.addEventListener('pointerleave', stop);
  box.addEventListener('click', stop);
}

const iconButton = (icon, label, onclick, extra = '') =>
  h('button', { className: `btn btn-ghost btn-icon ${extra}`.trim(), type: 'button', innerHTML: icons[icon], ariaLabel: label, title: label, onclick });

// One history row. handlers: onOpen (its name was pressed), onResume, onDiscard, onRedownload, onMenu(item, button, meta), onSelect(item, range: Shift was held),
// selected (this row is), byDay (the list is under day headings). A finished row's name plays or shows it here (its picture selects it); folder, open and "more"
// sit on the right.
export function historyRow(item, handlers) {
  const meta = h('span', { className: 'history-meta' }); // spans: the row's name area is a button
  if (item.missing) meta.append(h('span', { className: 'badge badge-warn', textContent: 'Missing file' }));
  // Each part stays on one line; the dots between them are drawn by components.css, which hides the one at a line break.
  meta.append(...metaParts(item, handlers.byDay, handlers.byChannel?.(item)));

  const text = h('span', { className: 'history-text' }, h('span', { className: 'history-title', textContent: item.name, title: [item.title || item.name, item.channel].filter(Boolean).join('\n'), dir: 'auto' }), meta);
  const pending = !!PENDING[item.status];
  // Above, below or left of its picture in the list: that selects it too. (A key's click has no place: detail 0.)
  const besideThumb = (e) => e.detail > 0 && !handlers.pictures() && e.clientX < main.firstElementChild.getBoundingClientRect().right + 6;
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
    const open = (e) => (besideThumb(e) ? handlers.onSelect(item, e.shiftKey) : !item.missing && handlers.onOpen(item));
    const verb = item.format === 'subs' ? 'Open' : /^(image|slideshow)$/.test(item.format) ? 'View' : 'Play';
    main = h('button', { className: 'history-main', type: 'button', ariaDisabled: String(!!item.missing), tabIndex: item.missing ? -1 : 0, title: item.missing ? '' : `${verb} ${item.name}`, onclick: open }, thumbnail(item), text);
    const more = iconButton('more', 'More actions', () => handlers.onMenu(item, more, meta));
    actions = [
      iconButton('folder', 'Show in folder', () => showFile(item.file), 'history-inline'),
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
  if (pending) return li;
  selectable(main.firstElementChild, (range) => handlers.onSelect(item, range));
  li.addEventListener('click', (e) => e.target === li && besideThumb(e) && handlers.onSelect(item, e.shiftKey)); // the row's own edge, around its button
  if (!android && !item.missing && (item.format || 'mp4') === 'mp4') moving(main.firstElementChild, item, handlers.pictures);
  dragOut(main, () => (item.missing ? '' : item.file));
  return li;
}
