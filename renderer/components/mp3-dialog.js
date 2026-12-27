import { $, h, icons } from '../lib/dom.js';
import { showToast } from './toast.js';

// "MP3 details…" of a saved MP3: its title, creator and album, and its cover: another picture is cut square, as music
// players show it (downloader/mp3-edit.js writes them).
const dialog = $('mp3-dialog');
const box = $('mp3-picture');
const file = $('mp3-file');
const save = $('mp3-save');
const msg = $('mp3-dialog-msg');
const fields = { title: $('edit-title'), artist: $('edit-creator'), album: $('edit-album') };
const SIDE = 1000;
let item = null;
let picture = ''; // the new cover, '' while it stays
let onSaved = () => {};

const show = (src) => (src ? box.replaceChildren(h('img', { alt: 'Cover', src })) : (box.innerHTML = icons.music));

export async function openMp3(chosen, done) {
  item = chosen;
  onSaved = done;
  picture = msg.textContent = '';
  $('mp3-dialog-file').textContent = item.name;
  for (const f of Object.values(fields)) (f.value = ''), (f.disabled = true);
  save.disabled = true;
  show('');
  dialog.showModal();
  const r = await window.api.readMp3(item.id).catch((e) => ({ ok: false, error: e.message }));
  if (item !== chosen || !dialog.open) return;
  if (!r.ok) return void (msg.textContent = r.error);
  for (const [k, f] of Object.entries(fields)) (f.value = r.details[k]), (f.disabled = false);
  save.disabled = false;
  if (!picture) show(r.details.cover);
  fields.title.select();
}

$('mp3-choose').addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const [chosen] = file.files;
  file.value = '';
  if (!chosen) return;
  msg.textContent = '';
  try {
    const image = await createImageBitmap(chosen);
    const side = Math.min(image.width, image.height);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.min(SIDE, side), height: Math.min(SIDE, side) });
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff'; // under a see-through one
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    picture = canvas.toDataURL('image/jpeg', 0.92);
    show(picture);
  } catch {
    msg.textContent = 'This picture could not be opened. Choose a JPG, PNG or WebP.';
  }
});

$('mp3-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (save.disabled) return;
  save.disabled = true;
  save.classList.add('is-loading');
  const details = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value.trim()]));
  const r = await window.api.writeMp3(item.id, details, picture).catch((x) => ({ ok: false, error: x.message }));
  save.disabled = false;
  save.classList.remove('is-loading');
  if (!r.ok) return void (msg.textContent = r.error);
  dialog.close();
  onSaved(r.history);
  showToast('MP3 details saved.');
});
$('mp3-cancel').addEventListener('click', () => dialog.close());
