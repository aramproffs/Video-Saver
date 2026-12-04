import { h } from '../lib/dom.js';

// Settings switches marked data-pref="<name>", saved on change; a failed save puts the switch back and says
// why under it. A hint marked data-off-hint="<name>" shows (and describes that switch) only while it is off.
// onChange gets the full saved prefs, so the app can keep its copy current (for example, for sound).
export function init(prefs, onChange) {
  const hints = () => {
    for (const hint of document.querySelectorAll('[data-off-hint]')) {
      const box = document.querySelector(`[data-pref="${hint.dataset.offHint}"]`);
      hint.hidden = box.checked;
      if (hint.hidden) box.removeAttribute('aria-describedby');
      else box.setAttribute('aria-describedby', hint.id);
    }
  };
  for (const box of document.querySelectorAll('[data-pref]')) {
    box.checked = !!prefs[box.dataset.pref];
    box.addEventListener('change', async () => {
      const row = box.closest('label');
      if (row.nextElementSibling?.matches('.field-msg')) row.nextElementSibling.remove();
      const r = await window.api.setPrefs({ [box.dataset.pref]: box.checked }).catch((e) => ({ ok: false, error: e.message }));
      if (r.ok) return onChange(r.prefs), hints();
      box.checked = !box.checked;
      row.after(h('div', { className: 'field-msg', role: 'alert', textContent: r.error || 'This setting could not be saved.' }));
    });
  }
  hints();
}
