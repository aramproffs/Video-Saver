import { showToast } from '../components/toast.js';

// Sending a saved file on: "Copy file" on a computer (the file itself, to paste in a chat or a folder), Android's share
// sheet on a phone. On a computer a file can also be dragged out of the window.
const android = document.documentElement.dataset.platform === 'android';
export const SEND = android ? 'Share' : 'Copy file';

export async function sendFile(file) {
  const ok = await (android ? window.api.shareFile(file) : window.api.copyFile(file)).catch(() => false);
  if (android) return ok || showToast('This file could not be shared.');
  showToast(ok ? 'File copied. Paste it in a chat or a folder.' : 'The file could not be copied. Try Show in folder.');
}

// A drag that began in this window (a file of the list, a picture or text of the page) is nothing new to load when it is
// dropped here (url-input.js). The pointer reports no moves during a drag, so the next one means that it has ended.
let out = false;
export const draggedOut = () => out;
window.addEventListener('dragstart', () => (out = true), true);
window.addEventListener('pointermove', () => (out = false), true);

// Makes an element drag `file()` out of the window ('' for nothing to drag).
export function dragOut(node, file) {
  if (android) return;
  node.draggable = true;
  let dragged = false; // letting go of it over its own row is no click, which would open the file
  node.addEventListener('pointerdown', () => (dragged = false), true);
  node.addEventListener('click', (e) => dragged && (e.preventDefault(), e.stopImmediatePropagation()), true);
  node.addEventListener('dragstart', (e) => {
    dragged = true;
    e.preventDefault(); // the system drags the file instead of the page dragging a picture
    if (file()) window.api.dragFile(file());
  });
}
