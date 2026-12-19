import { $, h } from '../lib/dom.js';

const path = $('folder-path');
const button = $('change-folder');
const settingsPath = $('settings-folder-path');
const settingsButton = $('settings-folder-change');

// The save folder shows in the form (once a link has loaded) and in Settings > Accessibility.
function show(dir) {
  for (const p of [path, settingsPath]) {
    p.title = dir;
    p.replaceChildren(h('bdi', { textContent: dir }));
  }
}

async function change() {
  const chosen = await window.api.chooseFolder();
  if (!chosen) return;
  show(chosen);
  button.dispatchEvent(new Event('change', { bubbles: true })); // clears a "Save folder" error
}

export function init(dir) {
  show(dir);
  button.addEventListener('click', change);
  settingsButton.addEventListener('click', change);
  const open = $('settings-folder-open');
  open.hidden = !window.api.openFolder;
  open.addEventListener('click', () => window.api.openFolder());
}

export function setDisabled(disabled) {
  button.disabled = settingsButton.disabled = disabled;
}
