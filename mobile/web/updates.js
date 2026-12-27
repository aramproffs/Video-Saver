// Android app updates from the GitHub releases (VideoUpdatePlugin.kt; the desktop app has
// main/updater.js). Checked once per launch; after "Not now" the next launch asks again.
// "Update" downloads the APK in the app, then Android's installer asks to confirm. It waits while a download runs or is
// paused or a live stream is recorded (installing would end it) and while a dialog or Settings is open, like the desktop's.
import { registerPlugin } from '@capacitor/core';
import { explain } from './background.js';
import { releaseNotes } from '../../renderer/lib/release-notes.js';

const VideoUpdate = registerPlugin('VideoUpdate');

const busy = () => document.getElementById('app').classList.contains('is-busy') || !!document.querySelector('dialog[open], :popover-open, #recordings-list > li:not(.is-failed)');

export async function checkForUpdate() {
  const u = await VideoUpdate.check().catch(() => null); // offline or no release: ask next launch
  if (!u?.available) return;
  while (busy()) await new Promise((r) => setTimeout(r, 2000));
  const yes = await explain('Update available', `Media Saver ${u.version} is available (you have ${u.current}). Download and install it now?`, 'Update', releaseNotes(u.notes));
  if (yes) await download();
}

// A small dialog with the download progress; closing it (also with Back) stops the update.
async function download() {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'dialog' });
  dialog.innerHTML = '<h2 class="dialog-title">Downloading update</h2><p class="hint">Starting</p><div class="dialog-actions"><button class="btn btn-secondary" type="button">Cancel</button></div>';
  const [text, close] = [dialog.querySelector('p'), dialog.querySelector('button')];
  close.onclick = () => dialog.close();
  let closed = false;
  dialog.onclose = () => {
    closed = true;
    VideoUpdate.cancel(); // nothing to stop once the installer is open
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  const sub = await VideoUpdate.addListener('progress', ({ percent }) => (text.textContent = percent >= 0 ? `${percent}%` : 'Downloading'));
  try {
    if (closed) return;
    await VideoUpdate.install();
    dialog.close();
  } catch {
    text.textContent = 'The update could not be downloaded. Try again later.';
    close.textContent = 'Close';
  } finally {
    sub.remove();
  }
}
