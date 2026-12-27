import { $, icons } from '../lib/dom.js';
import { openMenu, menuKeys } from '../lib/menu.js';
import { showToast } from './toast.js';

// "When everything is finished: Sleep / Shut down" (desktop), for this one time: a button next to Pause and Cancel while
// downloads wait or a list runs, or next to a recording's title while only that runs; it says what is chosen. Once the last
// one has ended the computer does it after a minute, which main/power.js counts; the pop-up here says so and can stop it.
const button = $('when-done');
const menu = $('when-menu');
const dialog = $('power-dialog');
const progress = $('progress');
const WORDS = {
  sleep: { then: 'Then sleep', soon: 'Going to sleep', now: 'Sleep now', failed: 'The computer could not be put to sleep.' },
  shutdown: { then: 'Then shut down', soon: 'Shutting down', now: 'Shut down now', failed: 'The computer could not be shut down.' },
};
const MINUTE = 60;
let choice = '';
let offered = false;
let ticking;

export const chosen = () => choice;

function choose(value) {
  choice = value;
  button.lastElementChild.textContent = WORDS[value]?.then || '';
  button.classList.toggle('is-chosen', !!value);
  button.setAttribute('aria-label', `When everything is finished: ${WORDS[value]?.then || 'do nothing'}`);
  for (const item of menu.querySelectorAll('.menu-item')) {
    const on = item.dataset.then === value;
    item.setAttribute('aria-pressed', String(on));
    item.querySelector('.icon')?.remove();
    if (on) item.insertAdjacentHTML('beforeend', icons.check);
  }
  place();
}

// Where it is seen: with the running download, else with the recordings.
function place() {
  const head = progress.hidden ? $('recordings-head') : progress.querySelector('.progress-actions');
  if (button.parentElement !== head) progress.hidden ? head.append(button) : head.prepend(button);
  button.hidden = !window.api?.whenDone || !(offered || choice); // not there yet while the page loads on Android
}
new MutationObserver(place).observe(progress, { attributeFilter: ['hidden'] });

// Whether there is something to wait for; a choice that is made stays in view.
export function offer(on) {
  offered = on;
  place();
}

button.addEventListener('click', () => openMenu(menu, button.getBoundingClientRect()));
menuKeys(menu);
for (const item of menu.querySelectorAll('.menu-item'))
  item.addEventListener('click', () => {
    menu.hidePopover();
    choose(item.dataset.then);
    button.focus();
  });

// Everything has ended. canceled: by hand, so someone is there: the choice is dropped.
export async function finished(canceled) {
  const kind = choice;
  choose('');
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
choose('');
