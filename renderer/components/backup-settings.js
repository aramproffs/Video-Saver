import { $ } from '../lib/dom.js';
import { showToast } from './toast.js';

// Settings > Move to another device: Export saves the settings and history as one file, Import takes one over
// (main/backup.js) and starts the page anew with it. Not while downloads run or wait.
const exporting = $('backup-export');
const importing = $('backup-import');
const file = $('backup-file');
const msg = $('backup-msg');
const BUTTONS = [exporting, importing];
let busy = () => false;

function say(text, ok = false) {
  msg.textContent = text;
  msg.classList.toggle('is-success', ok);
}

async function act(button, call) {
  if (BUTTONS.some((b) => b.disabled)) return;
  say('');
  BUTTONS.forEach((b) => (b.disabled = true));
  button.classList.add('is-loading');
  const r = await call().catch((e) => ({ ok: false, error: e.message }));
  button.classList.remove('is-loading');
  BUTTONS.forEach((b) => (b.disabled = false));
  if (!r.ok) say(r.error || 'Something went wrong. Try again.');
  else if (r.saved) say(`Saved as ${r.saved}. Open it with Import on the other device.`, true);
}

// isBusy: whether a download runs or waits (runner.js).
export async function init(isBusy) {
  busy = isBusy;
  exporting.addEventListener('click', () => act(exporting, window.api.exportBackup));
  importing.addEventListener('click', () => (busy() ? say('Wait until your downloads have ended.') : file.click()));
  file.addEventListener('change', () => {
    const f = file.files[0];
    file.value = '';
    if (f) act(importing, async () => (f.size > 2e8 ? { ok: false, error: 'This is not a file exported by Media Saver.' } : window.api.importBackup(await f.text())));
  });
  $('settings').addEventListener('toggle', (e) => e.newState === 'closed' && say(''));
  const added = await window.api.importedBackup(); // the page started anew after an import
  if (added != null) showToast(`Settings imported. ${added ? `${added} ${added === 1 ? 'download was' : 'downloads were'} added to your history.` : 'Your history has all of its downloads already.'}`);
}
