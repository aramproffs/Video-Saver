import { $ } from '../lib/dom.js';

const options = $('theme-options');

// The preload already applied the saved theme; this keeps the switch in sync and saves changes.
export function init() {
  const current = document.documentElement.dataset.theme || 'light';
  options.querySelector(`input[value="${current}"]`).checked = true;
  options.addEventListener('change', (e) => {
    document.documentElement.dataset.theme = e.target.value;
    window.api.setTheme(e.target.value);
  });
}
