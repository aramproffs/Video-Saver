import { $ } from '../lib/dom.js';

const dialog = $('dup-dialog');
const detail = $('dup-detail');
let answer = () => {};

// match: { name, date } of the earlier download; what: what it was ("this video", "this as MP3", "this post"...).
// Resolves true for "Download again".
export function confirmDuplicate(match, what = 'this video') {
  $('dup-title').textContent = `You already downloaded ${what}.`;
  const when = match.date ? ` on ${new Date(match.date).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : '';
  // A locked history sends no name or date.
  detail.textContent = match.name ? `Saved as "${match.name}"${when}.` : 'It is in your history.';
  dialog.showModal();
  $('dup-again').focus();
  return new Promise((resolve) => (answer = resolve));
}

function close(value) {
  dialog.close();
  answer(value);
}

$('dup-again').addEventListener('click', () => close(true));
$('dup-cancel').addEventListener('click', () => close(false));
dialog.addEventListener('cancel', (e) => {
  e.preventDefault(); // Esc
  close(false);
});
