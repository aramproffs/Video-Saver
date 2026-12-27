import { $, h, reveal, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { openFile, showFile } from '../lib/open-file.js';
import { NO_PAUSE } from '../lib/stages.js';
import { SEND, sendFile, dragOut } from '../lib/send-file.js';
import { wantsCookies, addCookies } from './add-cookies.js';
import { canReport, copyDetails } from '../lib/failure-details.js';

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
const skippedList = $('result-skipped');
const actions = $('result-actions');
let onNewLink = () => {};

resultThumb.addEventListener('error', () => (resultThumb.hidden = true));

// onNewLink: the success result's "New link" (clears the link field for the next one).
export function init(handlers) {
  ({ onNewLink } = handlers);
  dragOut(result.querySelector('.result-main'), () => (result.classList.contains('is-success') ? saved : ''));
}

const pauseButton = $('pause');
const cancelButton = $('cancel');
let paused = null; // { onResume, onDiscard } while a download is paused
let saved = ''; // the file the result shows

// The tray menu's Pause or Resume presses the button here, so it is told what the button is now ('' while there is none).
let told = '';
function tellTray() {
  const running = !block.hidden;
  const now = !running || pauseButton.disabled ? '' : pauseButton.textContent;
  if (`${now}${running}` === told) return;
  told = `${now}${running}`;
  window.api.trayPause?.(now, running);
}
export const pressPause = () => block.hidden || pauseButton.disabled || pauseButton.click();
export const pressCancel = () => block.hidden || cancelButton.disabled || cancelButton.click(); // the taskbar's

pauseButton.addEventListener('click', () => {
  if (!paused) return window.api.pause();
  const { onResume } = paused;
  paused = null; // a playlist resumes inside the same running batch, so the block stays as it is
  pauseButton.textContent = 'Pause';
  stage.textContent = 'Resuming';
  tellTray();
  onResume();
});
cancelButton.addEventListener('click', () => (paused ? paused.onDiscard() : window.api.cancel()));

function formatEta(s) {
  if (s == null) return '';
  s = Math.round(s); // first: 59.6 s is "1 min", not "60 s"
  if (s < 60) return `${Math.max(1, s)}\u00a0s\u00a0left`; // never broken over two lines
  const m = Math.round(s / 60);
  return m < 60 ? `${m}\u00a0min\u00a0left` : `${Math.floor(m / 60)} h ${m % 60} min left`;
}

// "113 of 268 MB" (the unit once when both have it, "~268 MB" for a guessed total), '' before anything has come in.
function sizeText(b) {
  if (!b?.done) return '';
  const done = formatBytes(b.done, true);
  if (!(b.total > b.done)) return done;
  const total = formatBytes(b.total, true);
  const [n, unit] = done.split(' ');
  return `${total.endsWith(` ${unit}`) ? n : done} of ${b.about ? '~' : ''}${total}`;
}

// The window title shows the running download's percent ("37% · Media Saver": Alt+Tab, the taskbar button's tooltip).
const TITLE = document.title;
const setTitle = (pct) => (document.title = pct == null ? TITLE : `${pct}% · ${TITLE}`);

// The bar in as many parts as the list has videos, while they are wide enough to see; 0: one bar.
function setParts(n) {
  bar.classList.toggle('is-list', n > 1 && n <= 40);
  bar.style.setProperty('--parts', n || 1);
}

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
// skipped: a list's videos that were not downloaded, [{ title, reason }].
function showResult(kind, text, note, buttons, { scroll = true, final = false, file = '', thumb = '', skipped = [] } = {}) {
  block.hidden = true;
  tellTray();
  setTitle();
  result.className = `result is-${kind}${final ? ' is-final' : ''}`;
  resultText.innerHTML = icons[kind === 'success' ? 'check' : 'alert'];
  resultText.append(h('span', { textContent: text }));
  resultFile.textContent = file;
  resultNote.textContent = note || '';
  skippedList.replaceChildren(...skipped.map((s) => h('li', {}, h('p', { className: 'skipped-title', textContent: s.title, dir: 'auto' }), h('p', { className: 'skipped-reason', textContent: s.reason }))));
  skippedList.hidden = !skipped.length;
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
  setParts(0);
  setPercent(0);
  reveal(block);
  pauseButton.disabled = cancelButton.disabled = false;
  tellTray();
}

// Status-only updates (retrying, waiting for connection) have no percent and keep the bar where it is.
// list: a list's download shows how far all of it is (Settings > Miscellaneous > Progress of the whole list): { total,
// percent, left: its seconds left or null, noun }; without it, each video fills the bar. Several videos at once (atOnce)
// always show as a whole, with how fast they come in together (speed).
export function update({ percent: p, speed, eta, bytes, stage: s, list }) {
  if (paused) return;
  if (list?.atOnce > 1) {
    stage.textContent = `${list.atOnce} at a time, ${list.done} of ${list.total} done`;
    setParts(list.total);
    setPercent(list.percent);
    stats.replaceChildren(...[list.speed > 0 && `${formatBytes(list.speed)}/s in total`, list.left != null && `Whole list: about ${formatEta(list.left)}`].filter(Boolean).map((textContent) => h('span', { textContent })));
    pauseButton.disabled = cancelButton.disabled = false;
    return tellTray();
  }
  const finishing = s.endsWith('Finishing');
  stage.textContent = s;
  setParts(list ? list.total : 0);
  if (p != null) setPercent(list ? list.percent : p);
  const now = finishing ? '' : [list ? p != null && `${Math.round(p * 100)}%` : sizeText(bytes), speed ? `${formatBytes(speed)}/s` : '', formatEta(eta)].filter(Boolean).join(', ');
  if (list) stats.replaceChildren(...[now && `This ${list.noun}: ${now}`, list.left != null && `Whole list: about ${formatEta(list.left)}`].filter(Boolean).map((textContent) => h('span', { textContent })));
  else stats.textContent = now;
  pauseButton.disabled = cancelButton.disabled = finishing;
  if (NO_PAUSE.test(s)) pauseButton.disabled = true; // ffmpeg at work: cancel only
  tellTray();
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
  tellTray();
}

// A finished download: what was saved, its file name and picture, Open first. final: see showResult;
// it also offers "New link".
// parts: a video saved as a file for each chapter, or (clip) for each part chosen of it.
export function done({ file, format, quality, note, clip, size, muted, music, parts }, { thumb = '', final = false } = {}) {
  const what = `${clip ? 'clip' : 'video'}${muted ? ' without sound' : music ? ' without music' : ''}`;
  const mb = size ? ` (${formatBytes(size)})` : '';
  const text =
    format === 'subs' ? (parts ? `Saved ${parts.length} ${/^Text/.test(quality) ? 'text' : 'subtitle'} files${mb}.` : `Saved ${/^Text/.test(quality) ? 'the text' : 'the subtitles'}${mb}.`)
    : /^GIF/.test(quality) ? `Saved GIF${mb}.`
    : parts ? `Saved ${parts.length} ${clip ? (parts.length === 1 ? 'part' : 'parts') : parts.length === 1 ? 'chapter' : 'chapters'} as ${format.toUpperCase()}${mb}.`
    : format === 'image' ? `Saved ${quality && quality !== 'Image' ? quality.toLowerCase() : 'thumbnail'}${mb}.` // story, photo, profile picture, banner
    : format === 'slideshow' ? `Saved ${quality}${mb}.` // "Saved 9 images"
    : format === 'mp3' ? `Saved MP3${clip ? ' clip' : ''}${music ? ' without music' : ''}${mb}.`
    : `Saved ${/^(Sharpened )?(Slideshow|Story|Photo|Post)$/.test(quality) ? quality.toLowerCase() : quality} ${what}${mb}.`;
  saved = file;
  const folder = ['Show in folder', () => showFile(saved), parts && final ? 'primary' : 'secondary'];
  const buttons = parts ? [folder] : [['Open', () => openFile(saved), final ? 'primary' : 'secondary'], folder, [SEND, () => sendFile(saved)]];
  if (final) buttons.push(['New link', onNewLink, 'ghost']);
  showResult('success', text, note, buttons, { final, thumb, file: nameOf(file) });
}

const nameOf = (file) => (file || '').split(/[\\/]/).pop();

// The file the result shows was renamed in the history.
export function renamed(from, to) {
  if (!to || from !== saved) return;
  saved = to;
  if (resultFile.textContent) resultFile.textContent = nameOf(to);
}

// A changed option brings the Download button back in place of a finished download's result.
export function dismissFinal() {
  if (!result.hidden && result.classList.contains('is-final')) result.hidden = true;
}

// Playlist summary: "Downloaded 10 of 12." plus each skipped item with its reason, and the folder
// they went to (`file`: the last one saved). stopped: why the rest was not tried. final: see showResult.
// retry: downloads just those not downloaded (`again`). local: files on this device, which are saved.
export function batchDone({ done, total, skipped, stopped, cancelled, file, again, local }, final = false, retry = null) {
  const text = `${cancelled ? (local ? 'Save canceled. ' : 'Download canceled. ') : ''}${local ? 'Saved' : 'Downloaded'} ${done} of ${total}.${stopped ? ` The rest was not tried. ${stopped}` : ''}`;
  saved = file || '';
  const buttons = file && done > 0 ? [['Show in folder', () => showFile(saved)]] : [];
  if (retry) {
    const n = again.items.length;
    if (skipped.some((s) => wantsCookies(s.reason))) buttons.unshift(['Add cookies', () => addCookies(retry)]);
    buttons.unshift([`Retry ${n} ${n === skipped.length ? 'skipped' : local ? 'not saved' : 'not downloaded'}`, retry, 'primary']);
  }
  if (final) buttons.push(['New link', onNewLink, 'ghost']);
  showResult(done > 0 && !cancelled && !stopped ? 'success' : 'error', text, '', buttons, { final, skipped });
}

// `update`: "Update engine and retry", when an engine update may fix the error. `scroll`: false when
// the error is already shown (and scrolled to) at its box. cookies: that one asks for sign-in cookies. report: { site,
// error, detail }, for "Copy details".
export function error(message, retry, update, scroll = true, cookies = false, report = null) {
  const buttons = update ? [['Update engine and retry', update]] : [['Retry', retry]];
  if (wantsCookies(message) || cookies) buttons.unshift(['Add cookies', () => addCookies(retry)]);
  if (canReport(report)) buttons.push(['Copy details', () => copyDetails(report), 'ghost']);
  showResult('error', message, '', buttons, { scroll });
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
  tellTray();
}

// Only how the last download ended (another link was loaded); a running download's progress stays.
export function hideResult() {
  result.hidden = true;
}
