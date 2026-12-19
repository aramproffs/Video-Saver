import { $ } from '../lib/dom.js';

const group = $('engine-channel');
const radios = [...group.querySelectorAll('input')];
const version = $('engine-version');
const check = $('engine-check');
const msg = $('engine-msg');
let current = ''; // yt-dlp version in use
let channel = 'stable';

const label = (v) => (v ? `Version ${v}` : 'Download engine not found.');

let busy = false; // a download runs or waits: it uses the engine, so updating waits (as "Update engine and retry" does)
let updating = false;

// app.js, whenever downloads start or end: Check for updates and the channel are off meanwhile, with the reason.
export function setBusy(on) {
  busy = on;
  if (updating) return;
  check.disabled = on;
  for (const r of radios) r.disabled = on;
  msg.textContent = on ? 'Updates wait until downloads finish.' : msg.textContent === 'Updates wait until downloads finish.' ? '' : msg.textContent;
}

// Updates yt-dlp on the saved channel. The button spins and the channel waits until it is done.
async function update() {
  if (busy) return;
  updating = true;
  msg.textContent = '';
  check.disabled = true;
  check.classList.add('is-loading');
  for (const r of radios) r.disabled = true;
  version.textContent = 'Updating…';
  const r = await window.api.updateEngine().catch(() => ({ ok: false, version: current }));
  updating = false;
  check.disabled = busy;
  check.classList.remove('is-loading');
  for (const x of radios) x.disabled = busy;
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
  // Read again whenever Settings opens: the engine also updates by itself after the app starts.
  const read = async () => {
    const v = (await window.api.engineVersion().catch(() => '')) || '';
    if (updating) return;
    current = v;
    version.textContent = label(current);
  };
  $('settings').addEventListener('toggle', (e) => e.newState === 'open' && !updating && read());
  await read();
}
