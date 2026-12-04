import { $, h } from '../lib/dom.js';

const dialog = $('delete-dialog');
const title = $('delete-title');
const detail = $('delete-detail');
const actions = $('delete-actions');
let answer = () => {};

function step(heading, text, buttons) {
  title.textContent = heading;
  detail.textContent = text;
  actions.replaceChildren(
    ...buttons.map(([label, kind, onclick]) => h('button', { className: `btn btn-${kind}`, type: 'button', textContent: label, onclick }))
  );
}

function close(value) {
  dialog.close();
  answer(value);
}

// Resolves 'entry' (history only), 'file' (history and file) or null; history.js confirms the choice.
export function chooseDelete(item) {
  const buttons = [
    ['Cancel', 'secondary', () => close(null)],
    ['Remove from list', 'secondary', () => close('entry')],
  ];
  if (!item.missing && item.file) buttons.push(['Delete file', 'danger', () => close('file')]);
  step('Delete download', `"${item.name}"`, buttons);
  dialog.showModal();
  return new Promise((resolve) => (answer = resolve));
}

dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  close(null);
});
