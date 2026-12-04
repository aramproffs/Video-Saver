// Android app updates from the GitHub releases (VideoUpdatePlugin.kt; the desktop app has
// main/updater.js). Checked once per launch; "Not now" waits 3 days before asking again.
// "Update" downloads the APK in the app, then Android's installer asks to confirm.
import { registerPlugin } from '@capacitor/core';
import { explain } from './background.js';

const VideoUpdate = registerPlugin('VideoUpdate');
const SNOOZE = 3 * 24 * 60 * 60 * 1000;

export async function checkForUpdate() {
  if (Date.now() < Number(localStorage.getItem('update-snoozed-until') || 0)) return;
  const u = await VideoUpdate.check().catch(() => null); // offline or no release: ask next launch
  if (!u?.available) return;
  const yes = await explain('Update available', `Media Saver ${u.version} is available (you have ${u.current}). Download and install it now?`, 'Update');
  if (!yes) return localStorage.setItem('update-snoozed-until', String(Date.now() + SNOOZE));
  await download();
}

// A small dialog with the download progress; on failure it says so and can be closed.
async function download() {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'dialog' });
  dialog.innerHTML = '<h2 class="dialog-title">Downloading update</h2><p class="hint">Starting</p><div class="dialog-actions"><button class="btn btn-secondary" type="button" hidden>Close</button></div>';
  const [text, close] = [dialog.querySelector('p'), dialog.querySelector('button')];
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  const sub = await VideoUpdate.addListener('progress', ({ percent }) => (text.textContent = percent >= 0 ? `${percent}%` : 'Downloading'));
  try {
    await VideoUpdate.install();
    dialog.close();
  } catch {
    text.textContent = 'The update could not be downloaded. Try again later.';
    close.hidden = false;
  } finally {
    sub.remove();
  }
}
