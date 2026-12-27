import { $, h } from '../lib/dom.js';
import { showToast } from './toast.js';

// "Rename 4…" for the selected downloads: words found in their names are taken out or replaced, and each new name shows before
// anything changes. Undo brings the old names back.
const dialog = $('rename-many');
const find = $('rename-find');
const by = $('rename-with');
const list = $('rename-many-list');
const hint = $('rename-many-hint');
const ok = $('rename-many-ok');
let items = [];
let onRenamed = () => {};

const partsOf = (item) => {
  const dot = item.format === 'slideshow' ? -1 : item.name.lastIndexOf('.');
  return dot > 0 ? [item.name.slice(0, dot), item.name.slice(dot)] : [item.name, ''];
};
// Capitals make no difference; what is left over ("Name  ", "Name -") is tidied where something was taken out. Signs a file
// name cannot hold are left out, as they are when it is renamed (downloader/filename.js).
function renamed(name) {
  const words = find.value;
  if (!words.trim()) return name;
  const next = name.replace(new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), () => by.value);
  return next === name ? name : next.replace(/[<>:"/\\|?*]/g, '').replace(/\s{2,}/g, ' ').replace(by.value.trim() ? /^[\s.]+|[\s.]+$/g : /^[\s\-–|,_.]+|[\s\-–|,_.]+$/g, '');
}

// The longest words all the names share, as a start: "(Official Video)".
function shared(names) {
  const [first, ...others] = names.map((n) => n.toLowerCase());
  let best = '';
  for (let i = 0; i < first.length; i++)
    for (let j = first.length; j > i + Math.max(best.length, 2); j--) {
      const part = first.slice(i, j);
      if (others.every((n) => n.includes(part))) best = names[0].slice(i, j);
    }
  return best.trim().length > 2 ? best.trim() : '';
}

const changes = () => items.map((item) => ({ item, name: partsOf(item)[0], end: partsOf(item)[1] })).map((x) => ({ ...x, next: renamed(x.name) })).filter((x) => x.next !== x.name);
function draw() {
  const all = changes();
  const folder = (x) => x.item.file.slice(0, x.item.file.length - x.item.name.length).toLowerCase();
  const taken = new Set();
  const twice = all.some((x) => {
    const key = folder(x) + (x.next + x.end).toLowerCase();
    return taken.has(key) || !taken.add(key);
  });
  const empty = all.some((x) => !x.next);
  hint.textContent = !find.value.trim() ? 'Type the words to take out or replace.' : !all.length ? 'None of the names holds these words.' : empty ? 'A file would be left without a name.' : twice ? 'Two files would get the same name.' : all.length < items.length ? `${items.length - all.length} ${items.length - all.length === 1 ? 'name stays' : 'names stay'} as ${items.length - all.length === 1 ? 'it is' : 'they are'}.` : '';
  list.replaceChildren(...all.map((x) => h('li', { dir: 'auto' }, h('s', { textContent: x.name + x.end }), h('b', { textContent: (x.next || '?') + x.end }))));
  list.hidden = !all.length;
  ok.disabled = !all.length || twice || empty;
  ok.textContent = `Rename ${all.length || ''} ${all.length === 1 ? 'file' : 'files'}`.replace('  ', ' ');
}

// done(history, [[old file, new file]]): the list after it.
export function openRenameMany(chosen, done) {
  items = chosen;
  onRenamed = done;
  $('rename-many-title').textContent = `Rename ${chosen.length} files`;
  find.value = shared(chosen.map((x) => partsOf(x)[0]));
  by.value = '';
  draw();
  dialog.showModal();
  find.select();
}

// One after another; a file that cannot be renamed keeps its name. pairs: [[id, name]].
async function rename(pairs) {
  let history = null;
  const failed = [];
  for (const [id, name] of pairs) {
    const r = await window.api.renameHistory(id, name).catch((e) => ({ ok: false, error: e.message }));
    if (r.ok) history = r.history;
    else failed.push([id, r.error]);
  }
  return { history, failed };
}

$('rename-many-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (ok.disabled) return;
  const all = changes();
  ok.disabled = true;
  const before = new Map(items.map((x) => [x.id, x.file]));
  const { history, failed } = await rename(all.map((x) => [x.item.id, x.next]));
  dialog.close();
  if (history) onRenamed(history, before);
  const done = all.filter((x) => !failed.some(([id]) => id === x.item.id));
  const undo = async () => {
    const now = new Map((history || []).map((x) => [x.id, x.file]));
    const r = await rename(done.map((x) => [x.item.id, x.name]));
    if (r.history) onRenamed(r.history, now);
    if (r.failed.length) showToast(r.failed[0][1]);
  };
  if (failed.length) showToast(`${failed.length} of ${all.length} could not be renamed. ${failed[0][1]}`, done.length ? 'Undo' : 'OK', done.length ? undo : null);
  else showToast(`${done.length} ${done.length === 1 ? 'file' : 'files'} renamed.`, 'Undo', undo);
});
for (const input of [find, by]) input.addEventListener('input', draw);
$('rename-many-cancel').addEventListener('click', () => dialog.close());
