import { $ } from '../lib/dom.js';

const dialog = $('rename-dialog');
const form = $('rename-form');
const input = $('rename-input');
const ext = $('rename-ext');
const msg = $('rename-msg');
let current = null; // { item, done }

function showError(text) {
  msg.textContent = text;
  input.setAttribute('aria-invalid', String(!!text));
}

// Renames a history item's file on disk (a missing one: only its name in the list); done(history) gets the updated list. The
// extension stays.
export function openRename(item, done) {
  const folder = item.format === 'slideshow'; // slideshow images: a folder, no extension
  const dot = folder ? -1 : item.name.lastIndexOf('.');
  input.value = dot > 0 ? item.name.slice(0, dot) : item.name;
  ext.textContent = folder ? 'folder' : dot > 0 ? item.name.slice(dot) : '';
  $('rename-hint').hidden = !item.missing;
  showError('');
  current = { item, done };
  dialog.showModal();
  input.select();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault(); // stay open until the rename worked
  if (!input.value.trim()) return showError('Enter a file name.');
  const r = await window.api.renameHistory(current.item.id, input.value);
  if (!r.ok) return showError(r.error);
  dialog.close();
  current.done(r.history);
});
$('rename-cancel').addEventListener('click', () => dialog.close());
