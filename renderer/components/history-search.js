import { $ } from '../lib/dom.js';
import { dayGroup } from './history-row.js';

const search = $('history-search');
const format = $('history-format');
const date = $('history-date');
const sort = $('history-sort');

const DAY = 24 * 60 * 60 * 1000;

function since() {
  if (!date.value) return 0;
  if (date.value === 'today') return new Date().setHours(0, 0, 0, 0);
  return Date.now() - Number(date.value) * DAY;
}

// True when any search text or filter is set (so an empty result means "No matches").
export const active = () => !!(search.value.trim() || format.value || date.value);
export const query = () => search.value.trim();

// Clears the search text and both filters.
export function reset() {
  search.value = format.value = date.value = '';
}

// Found by who made it alone: its row then names the channel.
export function byChannel(h) {
  const q = search.value.trim().toLowerCase();
  return !!q && !!h.channel && h.channel.toLowerCase().includes(q) && !`${h.name} ${h.title || ''} ${h.platform || ''}`.toLowerCase().includes(q);
}

// Matches file name, video title, channel and site ("TikTok"), then format and date.
export function filter(items) {
  const q = search.value.trim().toLowerCase();
  const from = since();
  return items.filter(
    (h) =>
      (!q || `${h.name} ${h.title || ''} ${h.channel || ''} ${h.platform || ''}`.toLowerCase().includes(q)) &&
      (!format.value || (format.value === 'missing' ? h.missing : (h.format || h.opts?.format || 'mp4') === format.value)) &&
      (!from || (h.date || 0) >= from)
  );
}

// The order: newest first (as the list comes, under day headings), largest first (under size headings) or by name.
export const byDay = () => sort.value === 'newest';
export function arrange(items) {
  if (byDay()) return items;
  const done = items.filter((h) => h.status === 'done');
  done.sort(sort.value === 'largest' ? (a, b) => (b.size || 0) - (a.size || 0) : (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return [...items.filter((h) => h.status !== 'done'), ...done];
}
const MB = 1024 * 1024;
export function groupOf(item) {
  if (byDay()) return dayGroup(item);
  if (item.status !== 'done') return 'Not finished';
  if (sort.value === 'name') return '';
  return item.missing ? 'Missing files' : item.size >= 1024 * MB ? 'Over 1 GB' : item.size >= 100 * MB ? '100 MB to 1 GB' : 'Under 100 MB';
}

export function init(onChange) {
  sort.addEventListener('change', onChange);
  search.addEventListener('input', onChange);
  format.addEventListener('change', onChange);
  date.addEventListener('change', onChange);
}
