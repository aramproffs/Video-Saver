import { $, h } from '../lib/dom.js';

const options = $('theme-options');

// The preload already applied the saved theme; this keeps the switch in sync and saves changes.
export function init() {
  const current = document.documentElement.dataset.theme || 'light';
  options.querySelector(`input[value="${current}"]`).checked = true;
  options.addEventListener('change', (e) => {
    document.documentElement.dataset.theme = e.target.value;
    window.api.setTheme(e.target.value);
  });
  addAbout();
}

// Last section of Settings: version and the license notice (GPL-3.0 asks programs with a user
// interface to show one). Added from here so it stays below the Android-only sections.
async function addAbout() {
  const text = h('p', { className: 'hint' });
  $('settings').append(h('section', { className: 'settings-section' }, h('h2', { className: 'settings-title' }, 'About'), text));
  const version = await window.api.appVersion().catch(() => '');
  text.textContent = `Video Saver ${version}. Free software under the GNU General Public License v3, with no warranty. Source code and licenses: github.com/aramproffs/Video-Saver`;
}
