import { $, h } from '../lib/dom.js';

const box = $('pin-box');
let onChange = () => {};
let uid = 0;

const button = (label, kind, onclick) => h('button', { className: `btn btn-${kind}`, type: 'button', textContent: label, onclick });

// A PIN field with its label above it and optional helper text under it; returns the input.
function pinField(label, helper) {
  const id = `pin-field-${++uid}`;
  const input = h('input', { className: 'input pin-input', id, type: 'password', inputMode: 'numeric', maxLength: 8, autocomplete: 'off' });
  const field = h('div', { className: 'field' }, h('label', { className: 'label', htmlFor: id, textContent: label }), input);
  if (helper) {
    field.append(h('p', { className: 'hint', id: `${id}-hint`, textContent: helper }));
    input.setAttribute('aria-describedby', `${id}-hint`);
  }
  return input;
}

// A small form in the box: fields, then the action and Cancel. 4 to 8 digits are checked here first (the
// host checks again). An error shows under the fields, tied to the field it is about, which is cleared and
// focused. save(...values) resolves { ok, state, note } or { ok: false, error, field }.
function form(state, inputs, saveLabel, kind, save) {
  const msg = h('div', { className: 'field-msg', id: `pin-msg-${++uid}`, role: 'alert' });
  const fail = (error, input) => {
    msg.textContent = error;
    for (const i of inputs) {
      const ids = (i.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== msg.id);
      if (i === input) ids.push(msg.id);
      if (i === input) i.setAttribute('aria-invalid', 'true');
      else i.removeAttribute('aria-invalid');
      if (ids.length) i.setAttribute('aria-describedby', ids.join(' '));
      else i.removeAttribute('aria-describedby');
    }
    input.value = '';
    input.focus();
  };
  const submit = async () => {
    const bad = inputs.find((i) => !/^\d{4,8}$/.test(i.value));
    if (bad) return fail(bad.value ? 'Use 4 to 8 digits.' : 'Enter a PIN of 4 to 8 digits.', bad);
    const r = await save(...inputs.map((i) => i.value));
    if (!r?.ok) return fail(r?.error || 'Something went wrong. Try again.', inputs[r?.field ?? 0]);
    onChange(r.state);
    view(r.state, r.note);
  };
  for (const i of inputs) i.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
  box.replaceChildren(...inputs.map((i) => i.parentElement), msg, h('div', { className: 'pin-actions' }, button(saveLabel, kind, submit), button('Cancel', 'secondary', () => view(state))));
  inputs[0].focus();
}

const withNote = async (call, note) => ({ ...(await call), note });

// Unlocking works here too: the only place while "Hide the PIN prompt" keeps it out of Recent downloads.
async function unlock(pin) {
  const r = await window.api.unlockHistory(pin);
  return r.ok ? { ok: true, state: { pinSet: true, locked: false }, note: 'History unlocked.' } : r;
}

// note: a short confirmation of the last change ("PIN saved."), shown until the next one. After a change
// (or Cancel), focus goes to the box's first button, so keyboard users keep their place.
function view(state, note = '') {
  const back = box.contains(document.activeElement);
  draw(state, note);
  if (back) box.querySelector('button')?.focus();
}

function draw(state, note) {
  for (const id of ['hide-lock-row', 'hide-lock-hint']) $(id).hidden = !state.pinSet;
  const done = note ? [h('p', { className: 'hint is-success', role: 'status', textContent: note })] : [];
  if (!state.pinSet) {
    box.replaceChildren(
      ...done,
      button('Lock history with a PIN', 'secondary', () => {
        const fields = [pinField('New PIN', '4 to 8 digits'), pinField('Repeat PIN')];
        form(state, fields, 'Save PIN', 'primary', (a, b) => (a !== b ? { ok: false, error: 'The PINs do not match.', field: 1 } : withNote(window.api.setPin(a), 'PIN saved.')));
      })
    );
    return;
  }
  box.replaceChildren(
    h('p', { className: 'hint', textContent: 'History is protected with a PIN. Once unlocked, it stays open until you lock it or restart the app.' }),
    ...done,
    h(
      'div',
      { className: 'pin-actions' },
      state.locked
        ? button('Unlock', 'secondary', () => form(state, [pinField('PIN')], 'Unlock', 'primary', unlock))
        : button('Lock now', 'secondary', async () => {
            const s = await window.api.lockHistory();
            onChange(s);
            view(s, 'History locked.');
          }),
      button('Change PIN', 'secondary', () => {
        const fields = [pinField('Current PIN'), pinField('New PIN', '4 to 8 digits'), pinField('Repeat new PIN')];
        form(state, fields, 'Save PIN', 'primary', (current, a, b) =>
          a !== b ? { ok: false, error: 'The new PINs do not match.', field: 2 } : withNote(window.api.setPin(a, current), 'PIN changed.')
        );
      }),
      button('Remove PIN', 'ghost', () => form(state, [pinField('Current PIN')], 'Remove PIN', 'danger', (current) => withNote(window.api.removePin(current), 'PIN removed.')))
    )
  );
}

// state: { pinSet, locked }. onChange(state) runs after the PIN is set, changed, removed or the history locked or unlocked.
export function init(state, changed) {
  onChange = changed;
  view(state);
}

export const refresh = view;
