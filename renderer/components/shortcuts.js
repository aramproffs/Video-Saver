import { $, h } from '../lib/dom.js';

const mac = /Mac/i.test(navigator.platform);
const MOD = mac ? 'Cmd' : 'Ctrl';
const LIST = [
  ['Paste link', [MOD, 'V']],
  ['Clear link (in the link field)', ['Esc']],
  ['Download', [MOD, 'Enter']],
  ['Settings', [MOD, ',']],
  ['Close Settings', ['Esc']], // the popover's own light dismiss
];

// Typing in a field (file name, search, clip times...) keeps the normal paste.
const typing = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=""], [contenteditable="true"]');

// The key pressed, whatever Caps Lock says; on a layout that types no Latin character there (Arabic, Cyrillic...),
// the key at that place on the keyboard.
const keyOf = (e) => (/^[\x20-\x7e]$/.test(e.key) ? e.key.toLowerCase() : { KeyV: 'v', Comma: ',' }[e.code] || e.key);

// onDownload starts the download, onPaste pastes a link (url-input.js, also when its button is Files); the settings
// popover handles the rest.
export function init({ onDownload, onPaste }) {
  $('shortcut-list').replaceChildren(...LIST.flatMap(([what, keys]) => [h('dt', { textContent: what }), h('dd', {}, ...keys.map((k) => h('kbd', { textContent: k })))]));
  $('settings-button').title = `Settings (${MOD}+,)`;
  $('download').title = `${MOD}+Enter`;
  const panel = $('settings');
  panel.addEventListener('toggle', (e) => e.newState === 'closed' && panel.classList.remove('no-anim'));

  window.addEventListener('keydown', (e) => {
    if (!(mac ? e.metaKey : e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (document.querySelector('dialog[open]')) return; // an open dialog has the keys (no download behind it)
    const key = keyOf(e);
    // Settings open: no paste or download behind it (Ctrl+, still closes it).
    if (panel.matches(':popover-open') && key !== ',') return;
    if (key === 'v' && !typing(document.activeElement)) {
      e.preventDefault();
      if (!$('paste').disabled) onPaste();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onDownload();
    } else if (key === ',') {
      e.preventDefault();
      if (panel.matches(':popover-open')) return panel.hidePopover(); // pressed again: closes it
      // Opened from the keyboard: no animation, and focus goes into the panel (it returns on close).
      panel.classList.add('no-anim');
      panel.showPopover();
      panel.querySelector('input[name="theme"]:checked')?.focus();
    }
  });
}
