import { showToast } from '../components/toast.js';

// Opens a saved file (history rows, a finished download). The host answers with a text when it could not.
export async function openFile(file) {
  const problem = await window.api.openFile(file).catch((e) => e.message);
  if (problem) showToast('This file could not be opened. It may have been moved or renamed, or no app here opens this type.');
}
