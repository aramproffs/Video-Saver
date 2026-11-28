import { $, h } from '../lib/dom.js';

const box = $('pin-box');
let onChange = () => {};

const pinInput = (label) => h('input', { className: 'input', type: 'password', inputMode: 'numeric', maxLength: 8, autocomplete: 'off', ariaLabel: label, placeholder: label });

function view(state) {
  const msg = h('div', { className: 'field-msg', role: 'alert' });
  const button = (label, kind, onclick) => h('button', { className: `btn btn-${kind}`, type: 'button', textContent: label, onclick });

  // A small form inside the box: inputs, then Save/Cancel; errors show below the inputs.
  const form = (inputs, saveLabel, save) => {
    const submit = async () => {
      const r = await save(...inputs.map((i) => i.value));
      if (!r?.ok) {
        msg.textContent = r?.error || '';
        return inputs[0].focus();
      }
      onChange(r.state);
      view(r.state);
    };
    for (const i of inputs) i.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    box.replaceChildren(...inputs, msg, h('div', { className: 'pin-actions' }, button(saveLabel, 'primary', submit), button('Cancel', 'secondary', () => view(state))));
    inputs[0].focus();
  };

  if (!state.pinSet) {
    box.replaceChildren(
      button('Lock history with a PIN', 'secondary', () => {
        const pin = pinInput('New PIN (4 to 8 digits)');
        const again = pinInput('Repeat PIN');
        form([pin, again], 'Save PIN', (a, b) => (a !== b ? { ok: false, error: 'The PINs do not match.' } : window.api.setPin(a)));
      })
    );
    return;
  }
  box.replaceChildren(
    h('p', { className: 'hint', textContent: 'History is protected with a PIN. Once unlocked, it stays open until you lock it or restart the app.' }),
    h(
      'div',
      { className: 'pin-actions' },
      button('Lock now', 'secondary', async () => {
        const s = await window.api.lockHistory();
        onChange(s);
        view(s);
      }),
      button('Remove PIN', 'secondary', () => form([pinInput('Current PIN')], 'Remove PIN', (current) => window.api.removePin(current)))
    )
  );
}

// state: { pinSet, locked }. onChange(state) runs after the PIN is set, removed or the history locked.
export function init(state, changed) {
  onChange = changed;
  view(state);
}

export const refresh = view;
