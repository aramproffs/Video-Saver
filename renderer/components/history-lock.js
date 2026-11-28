import { $ } from '../lib/dom.js';
import * as history from './history.js';

const form = $('history-locked');
const pin = $('unlock-pin');
const msg = $('unlock-msg');

// Shows the PIN prompt in place of the history list while it is locked.
export function set({ locked }) {
  form.hidden = !locked;
  pin.value = '';
  msg.textContent = '';
  history.setLocked(locked);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await window.api.unlockHistory(pin.value);
  if (!r.ok) {
    msg.textContent = r.error;
    pin.setAttribute('aria-invalid', 'true');
    return pin.select();
  }
  pin.removeAttribute('aria-invalid');
  set({ locked: false });
  history.render(r.history);
});
