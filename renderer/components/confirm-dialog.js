import { $ } from '../lib/dom.js';

const dialog = $('confirm-dialog');
const cancel = $('confirm-cancel');
const ok = $('confirm-ok');
let answer = () => {};
let trigger = null;

// "Are you sure?" with a danger button. Resolves true for confirm, false for Cancel, Esc or a click outside.
// Focus starts on Cancel and returns to `returnTo` (default: whatever had focus) when it closes.
export function confirmAction({ title, message, confirm, returnTo }) {
  $('confirm-title').textContent = title;
  $('confirm-message').textContent = message;
  ok.textContent = confirm;
  trigger = returnTo || document.activeElement;
  dialog.showModal();
  cancel.focus();
  return new Promise((resolve) => (answer = resolve));
}

function close(value) {
  dialog.close();
  if (trigger?.isConnected) trigger.focus();
  answer(value);
}

ok.addEventListener('click', () => close(true));
cancel.addEventListener('click', () => close(false));
dialog.addEventListener('cancel', (e) => {
  e.preventDefault(); // Esc
  close(false);
});
// A backdrop click lands on the <dialog> itself, outside its box.
dialog.addEventListener('click', (e) => {
  const r = dialog.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  if (e.target === dialog && !inside) close(false);
});
