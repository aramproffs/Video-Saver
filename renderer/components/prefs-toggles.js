// Settings checkboxes marked data-pref="<name>" (notifications, sound, minimize to tray), saved on change.
// onChange gets the full saved prefs, so the app can keep its copy current (for example, for sound).
export function init(prefs, onChange) {
  for (const box of document.querySelectorAll('[data-pref]')) {
    box.checked = !!prefs[box.dataset.pref];
    box.addEventListener('change', async () => {
      const r = await window.api.setPrefs({ [box.dataset.pref]: box.checked });
      if (r.ok) onChange(r.prefs);
    });
  }
}
