import { $ } from '../lib/dom.js';

const toast = $('toast');
const action = $('toast-action');
let timer = 0;
let onAction = null;
let waiting = []; // messages that came while one with an action (Undo) was shown

// A short message at the bottom with an optional action button (e.g. "History cleared. Undo"), hidden after `ms`.
// One without an action waits for one that has it, so its Undo is not taken away.
export function showToast(text, label = '', onClick = null, ms = 8000) {
  if (!toast.hidden && onAction && !onClick) return void waiting.push([text, label, onClick, ms]);
  $('toast-text').textContent = text;
  action.textContent = label;
  action.hidden = !label;
  onAction = onClick;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(hideToast, label ? ms : Math.min(ms, 4000));
}

export function hideToast() {
  clearTimeout(timer);
  toast.hidden = true;
  onAction = null;
  if (waiting.length) showToast(...waiting.shift());
}

// Ctrl+Z (shortcuts.js): presses Undo while a message offers it. Returns whether it did.
export function undo() {
  if (toast.hidden || action.hidden || action.textContent !== 'Undo') return false;
  action.click();
  return true;
}

action.addEventListener('click', () => {
  const run = onAction;
  hideToast();
  run?.();
});
