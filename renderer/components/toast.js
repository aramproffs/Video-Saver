import { $ } from '../lib/dom.js';

const toast = $('toast');
const action = $('toast-action');
let timer = 0;
let onAction = null;

// A short message at the bottom with an optional action button (e.g. "History cleared. Undo"), hidden after `ms`.
export function showToast(text, label = '', onClick = null, ms = 8000) {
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
}

action.addEventListener('click', () => {
  const run = onAction;
  hideToast();
  run?.();
});
