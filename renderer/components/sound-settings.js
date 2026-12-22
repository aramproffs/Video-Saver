import { $, h } from '../lib/dom.js';
import * as sound from '../lib/sound.js';

// Settings > Notifications > Sound, inline under "Play a sound": completion sound (Default, other files in
// assets/sounds/, a custom file, None; on Android also the channel's own sound), Play, Choose file, volume
// (plays a preview when let go), reset. Its summary shows the choice, or "Off" while sounds are off.
const msg = $('sound-msg');
const picker = $('sound-file');
const volume = $('sound-volume');
const soundOn = document.querySelector('[data-pref="sound"]'); // the "Play a sound" switch
const KINDS = ['done']; // failures play no sound
// Not window.api: on Android it is set up only after this module has loaded (platform.js awaits it).
const android = document.documentElement.dataset.platform === 'android';
// Fallback for fields an older saved settings object (or host) does not have yet.
const DEFAULTS = { doneSound: 'default', errorSound: 'default', soundVolume: 70, doneCustom: '', errorCustom: '' };
let prefs = {};
let onChange = () => {};
let picking = null; // kind the file picker is choosing for

function fillSelect(kind) {
  const choice = prefs[`${kind}Sound`];
  const custom = prefs[`${kind}Custom`];
  const extra = sound.extraFiles();
  const opts = [['default', 'Default'], ...extra.map((f) => [`file:${f}`, f])];
  if (choice.startsWith('file:') && !extra.includes(choice.slice(5))) opts.push([choice, `${choice.slice(5)} (not found)`]);
  if (custom) opts.push(['custom', `Custom: ${custom.slice(kind.length + 1)}`]);
  if (android) opts.push(['system', 'Android notification sound']);
  opts.push(['none', 'None']);
  const select = $(`${kind}-sound`);
  select.replaceChildren(...opts.map(([value, textContent]) => h('option', { value, textContent })));
  select.value = choice === 'custom' && !custom ? 'default' : choice;
  $(`${kind}-play`).disabled = choice !== 'system' && !sound.source(kind, prefs);
  $(`${kind}-custom`).hidden = !custom;
  $(`${kind}-custom-name`).textContent = custom ? `Custom file: ${custom.slice(kind.length + 1)}` : '';
}

function draw() {
  KINDS.forEach(fillSelect);
  const choice = $('done-sound').selectedOptions[0]?.textContent || 'Default';
  $('sound-current').textContent = !soundOn.checked ? 'Off' : prefs.doneSound === 'none' ? choice : `${choice}, ${prefs.soundVolume}%`;
  volume.value = prefs.soundVolume;
  $('sound-volume-value').textContent = `${prefs.soundVolume}%`;
  $('sound-missing').hidden = !!sound.defaultFile('done');
}

function update(saved) {
  onChange(saved);
  prefs = { ...prefs, ...saved };
  draw();
}

async function save(patch) {
  msg.textContent = '';
  const r = await window.api.setPrefs(patch);
  if (r.ok) update(r.prefs);
  else msg.textContent = r.error;
}

// Length in seconds, or null when the file cannot be decoded.
const duration = (file) =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (v) => (URL.revokeObjectURL(url), resolve(v));
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => done(null);
    a.src = url;
  });

async function check(file) {
  if (!/\.(mp3|wav|ogg|m4a)$/i.test(file.name)) return 'Choose an MP3, WAV, OGG or M4A file.';
  if (file.size > 5 * 1024 * 1024) return 'The file is larger than 5 MB. Choose a shorter sound.';
  const seconds = await duration(file);
  if (seconds === null) return 'This file cannot be played. Choose another audio file.';
  if (seconds > 10) return `This sound is ${Math.ceil(seconds * 10) / 10} seconds long. Choose one of 10 seconds or less.`;
  return '';
}

export async function init(saved, changed) {
  prefs = { ...DEFAULTS, ...saved };
  onChange = changed;
  await sound.load();
  for (const kind of KINDS) {
    const select = $(`${kind}-sound`);
    select.addEventListener('change', () => save({ [`${kind}Sound`]: select.value }));
    $(`${kind}-play`).addEventListener('click', () => sound.play(kind, prefs, true));
    $(`${kind}-custom-remove`).addEventListener('click', async () => {
      msg.textContent = '';
      const r = await window.api.removeCustomSound(kind);
      if (r.ok) update(r.prefs);
      else msg.textContent = r.error;
      select.focus(); // the Remove button disappears
    });
  }
  $('done-choose').addEventListener('click', () => {
    picking = 'done';
    picker.value = '';
    picker.click();
  });
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file || !picking) return;
    msg.textContent = (await check(file)) || '';
    if (msg.textContent) return;
    const r = await window.api.saveCustomSound(picking, file.name, await file.arrayBuffer());
    if (r.ok) update(r.prefs);
    else msg.textContent = r.error;
  });
  volume.addEventListener('input', () => ($('sound-volume-value').textContent = `${volume.value}%`));
  volume.addEventListener('change', async () => {
    await save({ soundVolume: Number(volume.value) });
    sound.play('done', prefs, true); // hear the new volume
  });
  $('sound-reset').addEventListener('click', () => save({ doneSound: 'default', errorSound: 'default', soundVolume: 70 }));
  soundOn.addEventListener('change', draw);
  if (android) {
    const open = h('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Change Android notification sound' });
    open.addEventListener('click', () => window.api.openSoundSettings().catch(() => (msg.textContent = 'Your Android version does not allow changing it.')));
    $('sound-reset').before(open);
  }
  draw();
}
