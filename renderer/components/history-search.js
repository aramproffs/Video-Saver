import { $ } from '../lib/dom.js';

const search = $('history-search');
const format = $('history-format');
const date = $('history-date');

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

// Matches file name and video title, then format and date.
export function filter(items) {
  const q = search.value.trim().toLowerCase();
  const from = since();
  return items.filter(
    (h) =>
      (!q || `${h.name} ${h.title || ''}`.toLowerCase().includes(q)) &&
      (!format.value || (h.format || h.opts?.format || 'mp4') === format.value) &&
      (!from || (h.date || 0) >= from)
  );
}

export function init(onChange) {
  search.addEventListener('input', onChange);
  format.addEventListener('change', onChange);
  date.addEventListener('change', onChange);
}
