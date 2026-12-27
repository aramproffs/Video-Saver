import { $, h } from '../lib/dom.js';
import { formatDuration } from '../lib/time.js';

// More options > Download a clip > Find what is said: a word or a few, looked for in the video's subtitles (those chosen
// under Download subtitles, else the first in a language of the user's). A click on a line starts the clip there. The
// subtitles are read once the field is used.
const root = $('words');
const input = $('words-find');
const hint = $('words-hint');
const list = $('words-list');
const MOST = 60;
let url = '';
let trackOf = () => null; // the subtitles to look in: { code, auto, label }
let onPick = () => {};
let cues = null; // [{ start, end, text, plain }], of `read`
let read = '';
let picked = -1;

// Without accents, Arabic and Hebrew vowel signs, capitals or punctuation ("don't" is found as "dont" too). The signs of other
// scripts stay, which make another word (Hindi) or letter (Japanese). Chinese and Japanese have no spaces between words: those
// come from the lines of the subtitles.
const SIGNS = /[\u0300-\u036f\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g;
const KANA = '[\\u3040-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff]';
const NO_SPACE = new RegExp(KANA);
const plain = (text) => text.normalize('NFKD').replace(SIGNS, '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s]/gu, '').toLowerCase().replace(/\s+/g, ' ').replace(new RegExp(`(?<=${KANA}) (?=${KANA})`, 'g'), '');

export function init(handlers) {
  ({ trackOf, onPick } = handlers);
}
// info: the loaded video's, or none.
export function reset(info) {
  url = info?.kind === 'video' && info.subtitles?.length ? info.url : '';
  cues = null;
  read = input.value = hint.textContent = '';
  picked = -1;
  list.replaceChildren();
  list.hidden = true;
}
export const usable = () => !!url;
export const setHidden = (hidden) => (root.hidden = hidden || !url);

async function load() {
  const track = trackOf();
  const key = `${url} ${track?.code} ${track?.auto}`;
  if (!track || key === read) return;
  read = key;
  cues = null;
  hint.textContent = `Reading the subtitles (${track.label})…`;
  const r = await window.api.words(url, track).catch((e) => ({ ok: false, error: e.message }));
  if (read !== key) return; // another video or language meanwhile
  if (!r.ok) return (read = ''), void (hint.textContent = `${r.error} Type again to try once more.`);
  cues = r.cues.map((c) => ({ ...c, plain: plain(c.text) }));
  hint.textContent = '';
  search();
}

// Where the words are: in a line, or running on into the next one.
function find(q) {
  const found = [];
  cues.forEach((c, i) => {
    const next = cues[i + 1]?.plain || '';
    if (c.plain.includes(q) || ((q.includes(' ') || NO_SPACE.test(q)) && !next.includes(q) && plain(`${c.plain} ${next}`).includes(q))) found.push(i);
  });
  return found;
}

// The line with the found words marked, a longer one cut before them.
function line(text, q) {
  const words = text.replace(/\n/g, ' ');
  // Accents make the plain text shorter: its places are found letter by letter.
  const at = [];
  let bare = '';
  const chars = [...words];
  chars.forEach((ch, i) => {
    if (ch === ' ' && NO_SPACE.test(chars[i - 1]) && NO_SPACE.test(chars[i + 1])) return;
    for (const p of plain(ch)) (bare += p), at.push(i);
  });
  const from = bare.indexOf(q);
  if (from < 0) return [words];
  const [a, b] = [at[from], (at[from + q.length] ?? chars.length)];
  const cut = a > 34 ? a - 26 : 0;
  return [`${cut ? '…' : ''}${chars.slice(cut, a).join('')}`, h('mark', { textContent: chars.slice(a, b).join('') }), chars.slice(b).join('')];
}

function search() {
  const q = plain(input.value.trim());
  picked = -1;
  list.replaceChildren();
  list.hidden = true;
  if (!q || !cues) return void (cues && (hint.textContent = ''));
  const found = find(q);
  hint.textContent = !found.length ? `"${input.value.trim()}" is not in the subtitles.` : found.length > MOST ? `The first ${MOST} of ${found.length}. The clip starts at the line you choose.` : `${found.length === 1 ? 'Said once' : `Said ${found.length} times`}. The clip starts at the line you choose.`;
  list.append(
    ...found.slice(0, MOST).map((i) =>
      h('li', {}, h('button', { type: 'button', onclick: (e) => choose(i, e.currentTarget) }, h('time', { textContent: formatDuration(cues[i].start) }), h('span', { dir: 'auto' }, ...line(cues[i].text, q))))
    )
  );
  list.hidden = !found.length;
}

function choose(i, button) {
  picked = i;
  for (const b of list.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
  onPick(Math.max(0, cues[i].start), cues[i].end);
}

input.addEventListener('focus', () => url && load());
input.addEventListener('input', (e) => {
  e.stopPropagation(); // not an option of the download
  if (cues && read) search();
  load();
});
input.addEventListener('change', (e) => e.stopPropagation());
