import { $, helpTip } from '../lib/dom.js';

// Settings > Music remover > Memory use: whether Remove music's model is reloaded every 5 seconds of sound
// (about 1.4 GB of RAM, slower; the default) or stays loaded (about 2.6 GB, faster), as a segmented control
// saved on change (`musicReset`); a failed save goes back and says why.
const group = $('music-reset');
const hint = $('music-reset-hint');
const msg = $('music-reset-msg');
const HINTS = { on: 'Uses about 1.4 GB of RAM. Slower.', off: 'Uses about 2.6 GB of RAM. Faster.' };

function show(reset) {
  const value = reset ? 'on' : 'off';
  group.querySelector(`input[value="${value}"]`).checked = true;
  hint.textContent = HINTS[value];
}

export function init(prefs, onSaved) {
  show(prefs.musicReset);
  group.addEventListener('change', async (e) => {
    const musicReset = e.target.value === 'on';
    msg.textContent = '';
    const saved = await window.api.setPrefs({ musicReset }).catch((err) => ({ ok: false, error: err.message }));
    if (!saved.ok) {
      msg.textContent = saved.error;
      return show(!musicReset);
    }
    show(musicReset);
    onSaved({ musicReset });
  });
  helpTip($('music-reset-help-btn'));
}
