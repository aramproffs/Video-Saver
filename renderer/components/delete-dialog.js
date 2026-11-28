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

// Resolves 'entry' (history only), 'file' (history and file, confirmed) or null.
export function chooseDelete(item) {
  const confirmFile = () =>
    step('Move the file to the trash?', `"${item.name}" goes to the trash, where you can restore it.`, [
      ['Cancel', 'secondary', () => close(null)],
      ['Move to trash', 'danger', () => close('file')],
    ]);
  const buttons = [
    ['Cancel', 'secondary', () => close(null)],
    ['Remove from history only', 'secondary', () => close('entry')],
  ];
  if (!item.missing && item.file) buttons.push(['Remove and delete file', 'danger', confirmFile]);
  step('Delete download', `"${item.name}"`, buttons);
  dialog.showModal();
  return new Promise((resolve) => (answer = resolve));
}

dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  close(null);
});
