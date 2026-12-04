import { $ } from '../lib/dom.js';

const group = $('engine-channel');
const radios = [...group.querySelectorAll('input')];
const version = $('engine-version');
const check = $('engine-check');
const msg = $('engine-msg');
let current = ''; // yt-dlp version in use
let channel = 'stable';

const label = (v) => (v ? `Version ${v}` : 'Download engine not found.');

// Updates yt-dlp on the saved channel. The button spins and the channel waits until it is done.
async function update() {
  msg.textContent = '';
  check.disabled = true;
  check.classList.add('is-loading');
  for (const r of radios) r.disabled = true;
  version.textContent = 'Updating…';
  const r = await window.api.updateEngine().catch(() => ({ ok: false, version: current }));
  check.disabled = false;
  check.classList.remove('is-loading');
  for (const x of radios) x.disabled = false;
  const before = current;
  current = r.version || current;
  if (!r.ok) msg.textContent = 'Could not update. Check your connection.';
  version.textContent = !r.ok ? label(current) : current === before ? `${label(current)}. Up to date.` : `Updated to version ${current}.`;
}

// Settings > Download engine: the yt-dlp version in use, "Check for updates", and the update channel
// (Stable or Nightly) as a segmented control; a change updates at once.
export async function init(prefs) {
  channel = prefs.engineChannel;
  group.querySelector(`input[value="${channel}"]`).checked = true;
  group.addEventListener('change', async (e) => {
    const saved = await window.api.setPrefs({ engineChannel: e.target.value });
    if (saved.ok) {
      channel = e.target.value;
      return update();
    }
    msg.textContent = saved.error;
    group.querySelector(`input[value="${channel}"]`).checked = true;
  });
  check.addEventListener('click', update);
  current = (await window.api.engineVersion()) || '';
  version.textContent = label(current);
}
