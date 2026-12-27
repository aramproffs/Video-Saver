import { $ } from '../lib/dom.js';

// Two columns (base.css: a window from 1100 px with "Two columns in a wide window" on): Up next is a panel of its own
// over Recent downloads, where it stays in view; else it is the last part of the new download, under its button.
// A loaded playlist's videos take the right column there, with tabs to go to Recent downloads and back; else they stay
// in the form.
const queue = $('queue');
const recordings = $('recordings');
const root = document.documentElement;
const wide = matchMedia('(min-width: 1100px)');
const side = $('side');
const history = side.querySelector('.history');
const historyTop = history.querySelector('.history-top');
const listPanel = $('side-list');
const tabs = $('side-tabs');
let listed = false; // a playlist is loaded

const beside = () => wide.matches && root.dataset.wide === 'on';

function place() {
  const two = beside();
  if ((queue.parentElement === side) !== two) {
    if (two) side.prepend(recordings, queue);
    else $('composer').append(recordings, queue);
    for (const box of [recordings, queue]) box.classList.toggle('panel', two);
  }
  const list = $('playlist');
  const on = two && listed;
  if ((list.parentElement === listPanel) !== on) {
    if (on) listPanel.append(list);
    else $('slides').before(list);
  }
  showTab(on);
}

// The tabs head the panel that shows, so they stay where they are when the other one is picked.
function showTab(on) {
  const showList = on && tabs.querySelector(':checked').value === 'list';
  const focused = tabs.contains(document.activeElement);
  tabs.hidden = !on;
  listPanel.hidden = !showList;
  history.hidden = showList;
  const head = showList ? listPanel : historyTop;
  if (on && tabs.parentElement !== head) head.prepend(tabs);
  if (on && focused) tabs.querySelector(':checked').focus();
}
const pick = (tab) => (tabs.querySelector(`[value="${tab}"]`).checked = true);

// A playlist was loaded (it shows first) or is gone (playlist-list.js).
export function setList(on) {
  if (on) pick('list');
  listed = on;
  place();
}
let name = 'This list';
export const setName = (value = 'This list') => (name = value);
export const setCount = (n) => ($('side-tab-list').textContent = `${name} (${n})`);

// Ctrl+F searches Recent downloads, also while the playlist is in its place.
export function showHistory() {
  if (!history.hidden) return;
  pick('history');
  place();
}

tabs.addEventListener('change', place);
place();
wide.addEventListener('change', place);
new MutationObserver(place).observe(root, { attributeFilter: ['data-wide'] });
