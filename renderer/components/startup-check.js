import { $, reveal } from '../lib/dom.js';

// Start-up self-check banner: says what keeps the app from working instead of leaving a dead window.
// index.html loads this before app.js, so an error while the app starts (a module that fails to
// load, a failed start-up call) is shown too. app.js calls done() once it runs, then shows the
// host's checks (download engine, settings file: main/self-check.js, selfCheck on Android).
const banner = $('startup-error');
let running = false;

export function show(problems) {
  if (!problems.length) return;
  $('startup-error-text').textContent = problems.join(' ');
  reveal(banner);
}

window.addEventListener('error', (e) => !running && show([`Media Saver could not start: ${e.error?.message || e.message}`]));

export const done = () => (running = true);
