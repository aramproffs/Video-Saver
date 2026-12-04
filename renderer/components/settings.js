import { $ } from '../lib/dom.js';
import { applyTheme, normalize } from '../lib/theme.js';
import * as about from './about-settings.js';

const panel = $('settings');
const options = $('theme-options');

// The preload already applied the saved theme; this keeps the picker in sync and saves changes.
export function init() {
  const current = normalize(document.documentElement.dataset.themeChoice);
  applyTheme(current); // also starts following the OS when the choice is "system"
  options.querySelector(`input[value="${current}"]`).checked = true;
  options.addEventListener('change', (e) => {
    applyTheme(e.target.value, true);
    window.api.setTheme(e.target.value);
  });
  // Tabbing out of the open panel closes it, so focus never lands on a control hidden under it. Focus
  // that leaves the window (a file dialog) keeps it open; so does the gear, which toggles it itself.
  panel.addEventListener('focusout', (e) => {
    const to = e.relatedTarget;
    if (to && !panel.contains(to) && to !== $('settings-button')) panel.hidePopover();
  });
  about.init();
}
