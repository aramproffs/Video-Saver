import { $ } from '../lib/dom.js';

// Settings with a few values, saved on change; a failed save goes back and says why.
// Text size (`textSize`, desktop): the window's zoom in percent. File names (`nameStyle`): what a file is named after
// when no name is typed (downloader/title.js: namesOf), with an example under it. Videos at once in a list (`atOnce`).
const EXAMPLES = {
  title: 'Example: Night train to Bergen.mp4',
  channel: 'Example: Nordic Rails - Night train to Bergen.mp4',
  date: 'Example: 2026-12-14 - Night train to Bergen.mp4 (the day it was posted, where the site gives it).',
};

// onSaved gets { <pref>: value }.
export function init(prefs, onSaved) {
  const names = $('name-style');
  const size = $('text-size');
  const lanes = $('at-once');
  const show = {
    nameStyle: (v) => ((names.value = v), ($('name-style-hint').textContent = EXAMPLES[v])),
    textSize: (v) => (size.querySelector(`input[value="${v}"]`).checked = true),
    atOnce: (v) => (lanes.querySelector(`input[value="${v}"]`).checked = true),
  };
  const bind = (pref, node, msg, valueOf) => {
    show[pref](prefs[pref]);
    node.addEventListener('change', async (e) => {
      const value = valueOf(e.target.value);
      msg.textContent = '';
      const r = await window.api.setPrefs({ [pref]: value }).catch((err) => ({ ok: false, error: err.message }));
      if (!r.ok) return (msg.textContent = r.error || 'This setting could not be saved.'), show[pref](prefs[pref]);
      show[pref](value);
      onSaved({ [pref]: value });
    });
  };
  bind('nameStyle', names, $('name-style-msg'), String);
  bind('textSize', size, $('text-size-msg'), Number);
  bind('atOnce', lanes, $('at-once-msg'), Number);
}
