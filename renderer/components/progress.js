import { $, h, reveal, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { openFile } from '../lib/open-file.js';

const block = $('progress');
const stage = $('progress-stage');
const percent = $('progress-percent');
const bar = $('bar');
const fill = $('bar-fill');
const stats = $('progress-stats');
const name = $('progress-name');
const result = $('result');
const resultText = $('result-text');
const resultFile = $('result-file');
const resultNote = $('result-note');
const resultThumb = $('result-thumb');
const actions = $('result-actions');
let onNewLink = () => {};

resultThumb.addEventListener('error', () => (resultThumb.hidden = true));

// onNewLink: the success result's "New link" (clears the link field for the next one).
export function init(handlers) {
  ({ onNewLink } = handlers);
}

const pauseButton = $('pause');
const cancelButton = $('cancel');
let paused = null; // { onResume, onDiscard } while a download is paused

pauseButton.addEventListener('click', () => {
  if (!paused) return window.api.pause();
  const { onResume } = paused;
  paused = null; // a playlist resumes inside the same running batch, so the block stays as it is
  pauseButton.textContent = 'Pause';
  stage.textContent = 'Resuming';
  onResume();
});
cancelButton.addEventListener('click', () => (paused ? paused.onDiscard() : window.api.cancel()));

function formatEta(s) {
  if (s == null) return '';
  s = Math.round(s); // first: 59.6 s is "1 min", not "60 s"
  if (s < 60) return `${Math.max(1, s)} s left`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min left` : `${Math.floor(m / 60)} h ${m % 60} min left`;
}

// The window title shows the running download's percent ("37% · Media Saver": Alt+Tab, the taskbar button's tooltip).
const TITLE = document.title;
const setTitle = (pct) => (document.title = pct == null ? TITLE : `${pct}% · ${TITLE}`);

function setPercent(p) {
  const pct = Math.round(p * 100);
  fill.style.transform = `scaleX(${p})`;
  percent.textContent = `${pct}%`;
  bar.setAttribute('aria-valuenow', String(pct));
  if (!paused) setTitle(pct);
}

// The result sits under the bottom bar. While the options were scrolled, the progress stayed in view at
// the bottom; the result is then brought into view, so how it ended is never missed. buttons:
// [label, onclick, style = 'secondary']. final: it takes the Download button's place (a finished single
// download the form still shows) until an option is changed. file: the saved file's name, thumb: its picture.
function showResult(kind, text, note, buttons, { scroll = true, final = false, file = '', thumb = '' } = {}) {
  block.hidden = true;
  setTitle();
  result.className = `result is-${kind}${final ? ' is-final' : ''}`;
  resultText.innerHTML = icons[kind === 'success' ? 'check' : 'alert'];
  resultText.append(h('span', { textContent: text }));
  resultFile.textContent = file;
  resultNote.textContent = note || '';
  resultThumb.hidden = !thumb;
  if (thumb) resultThumb.src = thumb;
  actions.replaceChildren(...buttons.map(([label, onclick, style = 'secondary']) => h('button', { className: `btn btn-${style}`, type: 'button', textContent: label, onclick })));
  result.hidden = true;
  reveal(result);
  const r = result.getBoundingClientRect();
  if (scroll && (r.bottom > innerHeight || r.top < 0)) {
    result.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

// title: what is downloading (shown when the form has moved on to another link).
export function start(title = '') {
  paused = null;
  result.hidden = true;
  stage.textContent = 'Starting';
  name.textContent = title;
  stats.textContent = '';
  pauseButton.textContent = 'Pause';
  setPercent(0);
  reveal(block);
  pauseButton.disabled = cancelButton.disabled = false;
}

// Status-only updates (retrying, waiting for connection) have no percent and keep the bar where it is.
export function update({ percent: p, speed, eta, stage: s }) {
  if (paused) return;
  const finishing = s.endsWith('Finishing');
  stage.textContent = s;
  if (p != null) setPercent(p);
  stats.textContent = finishing ? '' : [speed ? `${formatBytes(speed)}/s` : '', formatEta(eta)].filter(Boolean).join(', ');
  pauseButton.disabled = cancelButton.disabled = finishing;
  if (s.endsWith('Changing speed') || s.endsWith('Removing sound') || s.endsWith('Removing music') || s.endsWith('Sharpening')) pauseButton.disabled = true; // ffmpeg after the download: cancel only
}

export function showPaused(onResume, onDiscard) {
  paused = { onResume, onDiscard };
  setTitle();
  result.hidden = true;
  stage.textContent = 'Paused';
  stats.textContent = '';
  pauseButton.textContent = 'Resume';
  pauseButton.disabled = cancelButton.disabled = false;
  reveal(block);
}

// A finished download: what was saved, its file name and picture, Open first. final: see showResult;
// it also offers "New link".
export function done({ file, format, quality, note, clip, size, muted, music }, { thumb = '', final = false } = {}) {
  const what = `${clip ? 'clip' : 'video'}${muted ? ' without sound' : music ? ' without music' : ''}`;
  const mb = size ? ` (${formatBytes(size)})` : '';
  const text =
    format === 'image' ? `Saved ${quality && quality !== 'Image' ? quality.toLowerCase() : 'thumbnail'}${mb}.` // story, photo, profile picture, banner
    : format === 'slideshow' ? `Saved ${quality}${mb}.` // "Saved 9 images"
    : format === 'mp3' ? `Saved MP3${clip ? ' clip' : ''}${music ? ' without music' : ''}${mb}.`
    : `Saved ${/^(Sharpened )?(Slideshow|Story|Photo|Post)$/.test(quality) ? quality.toLowerCase() : quality} ${what}${mb}.`;
  const buttons = [
    ['Open', () => openFile(file), final ? 'primary' : 'secondary'],
    ['Show in folder', () => window.api.showFile(file)],
  ];
  if (final) buttons.push(['New link', onNewLink, 'ghost']);
  showResult('success', text, note, buttons, { final, thumb, file: (file || '').split(/[\\/]/).pop() });
}

// A changed option brings the Download button back in place of a finished download's result.
export function dismissFinal() {
  if (!result.hidden && result.classList.contains('is-final')) result.hidden = true;
}

// Playlist summary: "Downloaded 10 of 12." plus each skipped item with its reason, and the folder
// they went to (`file`: the last one saved). final: see showResult.
export function batchDone({ done, total, skipped, cancelled, file }, final = false) {
  const text = `${cancelled ? 'Download canceled. ' : ''}Downloaded ${done} of ${total}.`;
  const note = skipped.map((s) => `Skipped "${s.title}": ${s.reason}`).join('\n');
  const buttons = file && done > 0 ? [['Show in folder', () => window.api.showFile(file)]] : [];
  if (final) buttons.push(['New link', onNewLink, 'ghost']);
  showResult(done > 0 && !cancelled ? 'success' : 'error', text, note, buttons, { final });
}

// `update`: "Update engine and retry", when an engine update may fix the error. `scroll`: false when
// the error is already shown (and scrolled to) at its box.
export function error(message, retry, update, scroll = true) {
  showResult('error', message, '', update ? [['Update engine and retry', update]] : [['Retry', retry]], { scroll });
}

// local: a file on this device, which was being saved.
export function canceled(retry, local = false) {
  showResult('error', local ? 'Save canceled.' : 'Download canceled.', '', retry ? [['Try again', retry]] : []);
}

export function hide() {
  paused = null;
  setTitle();
  block.hidden = true;
  result.hidden = true;
}

// Only how the last download ended (another link was loaded); a running download's progress stays.
export function hideResult() {
  result.hidden = true;
}
