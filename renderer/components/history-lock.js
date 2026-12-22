import { $ } from '../lib/dom.js';
import * as history from './history.js';
import * as pinSettings from './pin-settings.js';
import * as queue from './queue.js';

const form = $('history-locked');
const pin = $('unlock-pin');
const msg = $('unlock-msg');
let locked = false;
let hidden = false;

// Shows the PIN prompt in place of the history list while it is locked. With "Hide the PIN prompt" on it does
// not: Recent downloads then stays blank (no "Nothing saved yet"), and the history is unlocked in Settings.
function draw() {
  form.hidden = !locked || hidden;
  pin.value = '';
  msg.textContent = '';
  history.setLocked(locked);
  queue.setLocked(locked);
}

export function set(state) {
  locked = state.locked;
  draw();
}

export function setHidden(value) {
  if (value === hidden) return;
  hidden = value;
  draw();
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
  pinSettings.refresh({ pinSet: true, locked: false });
  history.render(r.history);
});
