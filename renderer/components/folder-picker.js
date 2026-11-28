import { $, h } from '../lib/dom.js';

const path = $('folder-path');
const button = $('change-folder');

function show(dir) {
  path.title = dir;
  path.replaceChildren(h('bdi', { textContent: dir }));
}

export function init(dir) {
  show(dir);
  button.addEventListener('click', async () => {
    const chosen = await window.api.chooseFolder();
    if (!chosen) return;
    show(chosen);
    button.dispatchEvent(new Event('change', { bubbles: true })); // clears a "Save folder" error
  });
}

export function setDisabled(disabled) {
  button.disabled = disabled;
}
