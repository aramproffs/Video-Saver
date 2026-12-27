import { showToast } from '../components/toast.js';

// Android: a saved video or picture in the phone's gallery.
export async function openGallery(file) {
  const problem = await window.api.openGallery(file).catch((e) => e.message);
  if (problem) showToast('No gallery here could open this file.');
}

// Shows a saved file in its folder (a phone: opens the folder). A computer answers with a text when it is no longer there.
export async function showFile(file) {
  const problem = await window.api.showFile(file).catch((e) => e.message);
  if (typeof problem === 'string' && problem) showToast('This file is no longer there. It may have been moved or renamed.');
}

// Opens a saved file (history rows, a finished download). The host answers with a text when it could not.
export async function openFile(file) {
  const problem = await window.api.openFile(file).catch((e) => e.message);
  if (problem) showToast('This file could not be opened. It may have been moved or renamed, or no app here opens this type.');
}
