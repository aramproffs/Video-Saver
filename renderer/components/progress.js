import { $, h, reveal, icons } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';

const block = $('progress');
const stage = $('progress-stage');
const percent = $('progress-percent');
const bar = $('bar');
const fill = $('bar-fill');
const stats = $('progress-stats');
const result = $('result');
const resultText = $('result-text');
const resultNote = $('result-note');
const actions = $('result-actions');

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
  if (s < 60) return `${Math.max(1, Math.round(s))} s left`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min left` : `${Math.floor(m / 60)} h ${m % 60} min left`;
}

function setPercent(p) {
  const pct = Math.round(p * 100);
  fill.style.transform = `scaleX(${p})`;
  percent.textContent = `${pct}%`;
  bar.setAttribute('aria-valuenow', String(pct));
}

function showResult(kind, text, note, buttons) {
  block.hidden = true;
  result.className = `result is-${kind}`;
  resultText.innerHTML = icons[kind === 'success' ? 'check' : 'alert'];
  resultText.append(h('span', { textContent: text }));
  resultNote.textContent = note || '';
  actions.replaceChildren(...buttons.map(([label, onclick]) => h('button', { className: 'btn btn-secondary', type: 'button', textContent: label, onclick })));
  result.hidden = true;
  reveal(result);
}

export function start() {
  paused = null;
  result.hidden = true;
  stage.textContent = 'Starting';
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
  if (s.endsWith('Changing speed')) pauseButton.disabled = true; // ffmpeg re-encode: cancel only
}

export function showPaused(onResume, onDiscard) {
  paused = { onResume, onDiscard };
  result.hidden = true;
  stage.textContent = 'Paused';
  stats.textContent = '';
  pauseButton.textContent = 'Resume';
  pauseButton.disabled = cancelButton.disabled = false;
  reveal(block);
}

export function done({ file, format, quality, note, clip, size }) {
  const what = clip ? 'clip' : 'video';
  const mb = size ? ` (${formatBytes(size)})` : '';
  showResult('success', format === 'mp3' ? `Saved MP3${clip ? ' clip' : ''}${mb}.` : `Saved ${quality} ${what}${mb}.`, note, [
    ['Show in folder', () => window.api.showFile(file)],
    ['Open', () => window.api.openFile(file)],
  ]);
}

// Playlist summary: "Downloaded 10 of 12." plus each skipped item with its reason.
export function batchDone({ done, total, skipped, cancelled }) {
  const text = `${cancelled ? 'Download canceled. ' : ''}Downloaded ${done} of ${total}.`;
  const note = skipped.map((s) => `Skipped "${s.title}": ${s.reason}`).join('\n');
  showResult(done > 0 && !cancelled ? 'success' : 'error', text, note, []);
}

export function error(message, retry) {
  showResult('error', message, '', [['Retry', retry]]);
}

export function canceled(retry) {
  showResult('error', 'Download canceled.', '', retry ? [['Try again', retry]] : []);
}

export function hide() {
  paused = null;
  block.hidden = true;
  result.hidden = true;
}
