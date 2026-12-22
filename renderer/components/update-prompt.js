import { $ } from '../lib/dom.js';
import { releaseNotes } from '../lib/release-notes.js';

// Desktop's "Update available" pop-up, like Android's (mobile/web/updates.js): every launch, as soon as main/updater.js
// finds a newer version. Windows: "Update" shows the download (it runs in the background anyway), then restarts into
// the new version. Mac: "Download" opens the release page. "Not now" installs nothing: the next launch asks again.
// The release's bullet points are listed under "What's new".
// It waits while a download runs, waits or is paused (the restart would stop it) and while a dialog or Settings is
// open (it would close Settings).
const dialog = $('update-dialog');
const later = $('update-later');
const now = $('update-now');
let state = null;
let current = '';
let asked = false;
let updating = false; // "Update" pressed: restart once the download is in
let busy = () => false;

// isBusy: whether a download is running, waiting or paused (app.js).
export async function init(isBusy) {
  if (!window.api.updateState) return; // Android asks in mobile/web/updates.js
  busy = isBusy;
  current = await window.api.appVersion();
  later.addEventListener('click', () => dialog.close());
  now.addEventListener('click', () => {
    updating = true;
    $('update-title').textContent = 'Downloading update';
    now.hidden = $('update-notes').hidden = true;
    later.textContent = 'Close'; // the download goes on; Settings > About then offers the restart
    later.focus();
    progress();
  });
  // A closing dialog or Settings panel (a popover) may be what held the pop-up back.
  document.addEventListener('close', check, true);
  document.addEventListener('toggle', check, true);
  window.api.onUpdateState((s) => {
    state = s;
    if (updating && dialog.open) progress(); // closed while downloading: no restart
    else check();
  });
  state = await window.api.updateState();
  check();
}

// Shows the pop-up when an update waits and nothing is in the way; app.js calls it when a download ends.
export function check() {
  if (!['downloading', 'ready', 'available'].includes(state?.status) || asked || busy()) return;
  if (document.querySelector('dialog[open], :popover-open')) return;
  asked = true;
  const mac = state.status === 'available'; // downloaded by hand
  $('update-message').textContent = `Media Saver ${state.version} is available (you have ${current}). ${mac ? 'Download it now?' : 'Download and install it now?'}`;
  const notes = releaseNotes(state.notes);
  $('update-notes').replaceChildren(...notes);
  $('update-notes').hidden = !notes.length;
  now.textContent = mac ? 'Download' : 'Update';
  dialog.showModal();
  later.focus(); // it opens unasked: a key meant for the page must not restart the app
}

// After "Update": the download's progress; once it is in, the app restarts to install it (Mac: the release page).
function progress() {
  if (state.status === 'ready' || state.status === 'available') {
    dialog.close();
    return window.api.installUpdate();
  }
  if (state.status === 'idle') {
    // The download failed; main/updater.js tries again at its next check.
    updating = false;
    $('update-message').textContent = 'The update could not be downloaded. Try again later.';
    return later.focus();
  }
  $('update-message').textContent = state.percent ? `${state.percent}%` : 'Downloading';
}
