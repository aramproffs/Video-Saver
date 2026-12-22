import { $ } from '../lib/dom.js';
import { showToast } from './toast.js';

// "When everything is finished: Sleep / Shut down" under Up next (desktop), for this one time: offered while downloads
// wait or a list runs. Once the last one has ended the computer does it after a minute, which main/power.js counts;
// the pop-up here says so and can stop it.
const row = $('when-done');
const choice = $('when-done-choice');
const dialog = $('power-dialog');
const WORDS = {
  sleep: { soon: 'Going to sleep', now: 'Sleep now', failed: 'The computer could not be put to sleep.' },
  shutdown: { soon: 'Shutting down', now: 'Shut down now', failed: 'The computer could not be shut down.' },
};
const MINUTE = 60;
let ticking;

export const chosen = () => choice.value;

// Shows or hides the row; a choice that is made stays in view. Returns whether it shows.
export function offer(on) {
  row.hidden = !window.api.whenDone || !(on || choice.value);
  return !row.hidden;
}

// Everything has ended. canceled: by hand, so someone is there: the choice is dropped.
export async function finished(canceled) {
  const kind = choice.value;
  choice.value = '';
  if (!kind || canceled) return;
  const words = WORDS[kind];
  const until = Date.now() + MINUTE * 1000;
  const tick = () => {
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    $('power-title').textContent = `${words.soon} in ${left} second${left === 1 ? '' : 's'}`;
  };
  tick();
  $('power-now').textContent = words.now;
  ticking = setInterval(tick, 1000);
  dialog.showModal();
  $('power-cancel').focus();
  const done = await window.api.whenDone(kind).catch(() => false);
  clearInterval(ticking);
  if (dialog.open) dialog.close();
  if (done === false) showToast(words.failed);
}

$('power-now').addEventListener('click', () => window.api.whenDoneNow());
$('power-cancel').addEventListener('click', () => window.api.whenDoneCancel());
dialog.addEventListener('cancel', (e) => {
  e.preventDefault(); // Esc
  window.api.whenDoneCancel();
});
