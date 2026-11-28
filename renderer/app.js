import './platform.js'; // first: on Android it sets up window.api before anything below runs
import { $ } from './lib/dom.js';
import * as urlInput from './components/url-input.js';
import * as preview from './components/preview.js';
import * as quality from './components/quality-picker.js';
import * as folder from './components/folder-picker.js';
import * as progress from './components/progress.js';
import * as history from './components/history.js';
import * as settingsPanel from './components/settings.js';
import * as fileName from './components/file-name.js';
import * as format from './components/format-picker.js';
import * as clip from './components/clip-inputs.js';
import * as subs from './components/subtitle-options.js';
import * as thumbnail from './components/thumbnail-option.js';
import * as playlist from './components/playlist-list.js';
import { confirmDuplicate } from './components/duplicate-dialog.js';
import * as shortcuts from './components/shortcuts.js';
import * as speed from './components/speed-picker.js';
import * as prefsToggles from './components/prefs-toggles.js';
import { play } from './lib/sound.js';
import * as sizeEstimate from './components/size-estimate.js';
import * as historyLock from './components/history-lock.js';
import * as pinSettings from './components/pin-settings.js';
import * as recovery from './components/recovery-banner.js';
import { showFieldError, clearFieldErrors, boxName } from './lib/field-errors.js';
const api = window.api;
const button = $('download');
const buttonLabel = $('download-label');

let link = null; // { url, platform } of the current valid link
let info = null;
let busy = false;
let fetchId = 0;

const isPlaylist = () => info?.kind === 'playlist';

function setButton(state) {
  button.disabled = state !== 'ready' || (isPlaylist() && !playlist.selected().length);
  button.classList.toggle('is-loading', state === 'loading' || state === 'downloading');
  const idle = isPlaylist() ? 'Download selected' : format.get() === 'mp3' ? 'Download MP3' : 'Download video';
  buttonLabel.textContent = { loading: 'Fetching info', downloading: 'Downloading' }[state] || idle;
}

function setFormat(value) {
  quality.setHidden(value === 'mp3');
  subs.setFormat(value);
  fileName.setExtension(value);
  if (isPlaylist()) markPlaylist(playlist.ids(), false);
  if (!busy) setButton(info ? 'ready' : 'idle');
}

function lock(locked) {
  urlInput.setDisabled(locked);
  quality.setDisabled(locked);
  format.setDisabled(locked);
  clip.setDisabled(locked);
  subs.setDisabled(locked);
  thumbnail.setDisabled(locked);
  speed.setDisabled(locked);
  fileName.setDisabled(locked);
  folder.setDisabled(locked);
  playlist.setDisabled(locked);
}

async function load(d) {
  const id = ++fetchId; // results from an older link are dropped
  link = d;
  info = null;
  clearFieldErrors();
  progress.hide();
  quality.reset(d?.platform);
  fileName.reset();
  clip.reset();
  subs.reset();
  playlist.hide();
  sizeEstimate.update();
  if (!d) {
    preview.hide();
    return setButton('idle');
  }
  urlInput.setError('');
  preview.showSkeleton();
  setButton('loading');
  const r = await api.fetchInfo(d.url);
  if (id !== fetchId) return;
  if (!r.ok) {
    preview.hide();
    urlInput.setError(r.error, () => load(d));
    return setButton('idle');
  }
  info = r.info;
  preview.show(info);
  thumbnail.setPlaylist(isPlaylist());
  if (isPlaylist()) {
    // Same format, quality, subtitle and thumbnail choices for every item; no clip or custom name.
    fileName.reset('', true);
    subs.reset('playlist');
    quality.setAll(info.platform);
    playlist.show(info);
  } else {
    fileName.reset(info.title);
    clip.reset(info.duration);
    subs.reset(info.subtitles);
    quality.set(info.platform, info.qualities);
  }
  sizeEstimate.update();
  setButton('ready');
}

// Runs one download call (new or resumed) and shows how it ended. `again` restarts a canceled new download.
async function runJob(call, again) {
  if (busy) return;
  busy = true;
  lock(true);
  setButton('downloading');
  clearFieldErrors();
  progress.start();
  const pending = call();
  // Main marks the entry as running before it answers this, so its Resume/Remove row disappears.
  api.getSettings().then((s) => history.render(s.history));
  const r = await pending;
  busy = false;
  lock(false);
  setButton(info ? 'ready' : 'idle');
  if (r.history) history.render(r.history);
  if (prefs.sound && !r.paused && !r.cancelled) play(r.ok && (!r.batch || r.done > 0) ? 'done' : 'failed');
  if (r.batch) progress.batchDone(r);
  else if (r.paused) progress.showPaused(() => resume(r.id), () => discard(r.id));
  else if (r.ok) progress.done(r.result);
  else if (r.cancelled) progress.canceled(again);
  else {
    // The message goes to the box it belongs to (link, quality, folder...); the result points there.
    const retry = r.id ? () => resume(r.id) : again;
    if (showFieldError(r.field, r.error)) progress.error(`Download failed. The problem is shown at ${boxName(r.field)}.`, retry);
    else progress.error(r.error, retry);
  }
}

function startBatch() {
  const items = playlist.selected();
  if (!items.length) return;
  const opts = { quality: quality.get(), name: '', format: format.get(), clip: null, subs: subs.read(), thumbnail: thumbnail.get(), speed: speed.get() };
  playlist.startBatch();
  runJob(() => api.downloadBatch(items, opts));
}

// Playlist progress events carry { batch: { index, total, status } }: "3 of 12: Downloading video".
function onProgress(p) {
  if (p.batch) playlist.setStatus(p.batch, p.percent);
  if (p.paused) return progress.showPaused(api.resumeBatch, api.cancel);
  if (p.stage) progress.update({ ...p, stage: p.batch ? `${p.batch.index + 1} of ${p.batch.total}: ${p.stage}` : p.stage });
}

// Marks playlist rows downloaded before in the current format (unselecting them when first listed).
async function markPlaylist(ids, unselect) {
  playlist.markDownloaded((await api.downloaded(ids, format.get())).map((d) => d.videoId), unselect);
}

async function start() {
  if (!info || busy) return;
  if (isPlaylist()) return startBatch();
  const c = clip.read();
  if (c.error) return clip.focus();
  const [dup] = await api.downloaded([info.id], format.get());
  if (dup && !(await confirmDuplicate(dup))) return;
  const opts = { quality: quality.get(), name: fileName.get(), format: format.get(), clip: c.clip, subs: subs.read(), thumbnail: thumbnail.get(), thumbName: thumbnail.getName(), speed: speed.get() };
  const url = link.url;
  const go = () => runJob(() => api.download(url, opts), go);
  go();
}

const resume = (id) => runJob(() => api.resume(id));

async function discard(id) {
  progress.hide();
  history.render(await api.discard(id));
}

settingsPanel.init();
const prefs = await api.getPrefs();
prefsToggles.init(prefs, (saved) => Object.assign(prefs, saved));
const settings = await api.getSettings();
folder.init(settings.saveDir);
history.init({ onResume: resume, onDiscard: discard, onRedownload: (id) => runJob(() => api.redownload(id)) });
history.render(settings.history);
recovery.init(await api.savedQueue(), {
  onResume: () => runJob(() => api.resumeQueue()),
  onDiscard: async () => history.render(await api.discardQueue()),
});
const lockState = await api.lockState();
historyLock.set(lockState);
pinSettings.init(lockState, async (state) => {
  historyLock.set(state);
  if (!state.locked) history.render((await api.getSettings()).history);
});
quality.reset();
urlInput.init({ onChange: load, onSubmit: start });
api.onProgress(onProgress);
playlist.init({
  onChange: () => !busy && info && setButton('ready'),
  onMore: (offset) => api.playlistMore(info.url, offset),
  onAdded: (ids) => markPlaylist(ids, true),
});
format.init(setFormat);
sizeEstimate.init(() => (info && !isPlaylist() ? { info, quality: quality.get(), format: format.get() } : null));
speed.init(subs.setSpeed);
shortcuts.init({ onDownload: start });
button.addEventListener('click', start);
$('filename').addEventListener('keydown', (e) => e.key === 'Enter' && start());
