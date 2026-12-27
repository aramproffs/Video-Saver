import { $ } from '../lib/dom.js';
import { showToast } from './toast.js';

// Audio > Plain text > "Show the text": what is said in the loaded video, in a box to change and copy without saving a file
// (downloader/words.js: textOf). Several languages come one after another. A list has no box: it has no one text.
const toggle = $('text-show');
const box = $('text-box');
const edit = $('text-edit');
const msg = $('text-msg');
const copy = $('text-copy');
const texts = new Map(); // languages -> their text, with what was changed in it
let url = '';
let languages = []; // the picked ones
let key = ''; // whose text the box holds or waits for

export function reset(link) {
  url = link;
  key = '';
  texts.clear();
  open(false);
}

// list: the picked languages, or null while Plain text is not chosen.
export function show(list) {
  toggle.hidden = !url || !list;
  box.hidden = toggle.hidden || toggle.getAttribute('aria-expanded') !== 'true';
  languages = list || [];
  if (!box.hidden) load();
}

function open(on) {
  toggle.setAttribute('aria-expanded', String(on));
  toggle.textContent = on ? 'Hide the text' : 'Show the text';
}

function fill(text, waiting = '') {
  edit.value = text;
  edit.readOnly = !text;
  edit.placeholder = waiting;
  copy.disabled = !text;
}

async function load() {
  const list = languages;
  const mine = JSON.stringify([url, ...list.map((l) => [l.code, l.auto])]);
  if (mine === key) return;
  key = mine;
  msg.textContent = '';
  if (texts.has(mine)) return fill(texts.get(mine));
  fill('', list.length ? 'Reading the text…' : 'Pick a language above.');
  const parts = [];
  const failed = [];
  for (const l of list) {
    const r = await window.api.videoText(url, l).catch((e) => ({ ok: false, error: e.message }));
    if (key !== mine) return; // another video or language meanwhile
    if (r.ok) parts.push(list.length > 1 ? `${l.label}\n\n${r.text}` : r.text);
    else failed.push(`${l.label}: ${r.error}`);
  }
  if (!list.length) return;
  fill(parts.join('\n\n\n'));
  if (!failed.length) return void texts.set(mine, edit.value);
  msg.textContent = `${failed.join(' ')} Hide the text and show it again to try once more.`;
}

toggle.addEventListener('click', () => {
  const on = toggle.getAttribute('aria-expanded') !== 'true';
  open(on);
  if (!on && msg.textContent) key = ''; // read again next time
  show(languages);
});
edit.addEventListener('input', (e) => {
  e.stopPropagation(); // not an option of the download
  if (!msg.textContent) texts.set(key, edit.value);
  copy.disabled = !edit.value;
});
edit.addEventListener('change', (e) => e.stopPropagation());
copy.addEventListener('click', async () => {
  const ok = await navigator.clipboard.writeText(edit.value).then(() => true, () => false);
  showToast(ok ? 'Text copied.' : 'The text could not be copied. Select it and copy it instead.');
});
