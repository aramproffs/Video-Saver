import { $, h } from '../lib/dom.js';

const mac = /Mac/i.test(navigator.platform);
const MOD = mac ? 'Cmd' : 'Ctrl';
const LIST = [
  ['Paste link', `${MOD}+V`],
  ['Download', `${MOD}+Enter`],
  ['Settings', `${MOD}+,`],
];

// Typing in a field (file name, search, clip times...) keeps the normal paste.
const typing = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=""], [contenteditable="true"]');

// onDownload starts the download; the Paste button and settings popover handle the rest.
export function init({ onDownload }) {
  $('shortcut-list').replaceChildren(...LIST.flatMap(([what, keys]) => [h('dt', { textContent: what }), h('dd', {}, h('kbd', { textContent: keys }))]));
  $('settings-button').title = `Settings (${MOD}+,)`;
  $('download').title = `${MOD}+Enter`;

  window.addEventListener('keydown', (e) => {
    if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (e.key === 'v' && !typing(document.activeElement)) {
      e.preventDefault();
      $('paste').click();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onDownload();
    } else if (e.key === ',') {
      e.preventDefault();
      if (!$('settings').matches(':popover-open')) $('settings').showPopover();
    }
  });
}
