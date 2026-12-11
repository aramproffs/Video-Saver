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
import * as moreOptions from './components/more-options.js';
import * as playlist from './components/playlist-list.js';
import { confirmDuplicate } from './components/duplicate-dialog.js';
import * as shortcuts from './components/shortcuts.js';
import * as speed from './components/speed-picker.js';
import * as muteOption from './components/mute-option.js';
import * as prefsToggles from './components/prefs-toggles.js';
import * as soundSettings from './components/sound-settings.js';
import * as sizeEstimate from './components/size-estimate.js';
import * as historyLock from './components/history-lock.js';
import * as pinSettings from './components/pin-settings.js';
import * as recovery from './components/recovery-banner.js';
import * as startupCheck from './components/startup-check.js';
import * as engineSettings from './components/engine-settings.js';
import * as slideshow from './components/slideshow-options.js';
import * as slidePicker from './components/slide-picker.js';
import * as imageFormat from './components/image-format.js';
import * as soundChoice from './components/sound-choice.js';
import * as channelImages from './components/channel-images.js';
import * as cookieSettings from './components/cookie-settings.js';
import { thumbSrc } from './components/history-row.js';
import * as runner from './runner.js';
import * as queue from './components/queue.js';
import * as updatePrompt from './components/update-prompt.js';
import { clearFieldErrors } from './lib/field-errors.js';
const api = window.api;
const appRoot = $('app');
const button = $('download');
const buttonLabel = $('download-label');
const buttonDetail = $('download-detail');

let link = null; // { url, platform } of the current valid link
let info = null;
let fetchId = 0;

const isPlaylist = () => info?.kind === 'playlist';
const isSlideshow = () => info?.kind === 'slideshow';
const isSound = () => info?.kind === 'sound'; // a TikTok sound page, as its MP3 (not while browsing its videos)
const ownOptions = () => isSlideshow() || isSound(); // these replace the video controls
let soundPage = null; // the loaded TikTok sound page; `info` is it or, while browsing, its videos
// What gets saved: 'mp4', 'mp3', 'image' (thumbnail only) or 'slideshow' (a photo post's images).
// History and duplicate checks use it too. One picked video of a carousel is an MP4.
const kind = () => (isSound() ? 'mp3' : isSlideshow() ? { images: { '': 'slideshow', mp4: 'mp4' }[slideshow.ext()] || 'image', video: 'mp4', mp3: 'mp3' }[slideshow.get()] : format.get());
const thumbOnly = () => format.get() === 'image' && !ownOptions();
const ext = () => (format.get() === 'image' ? imageFormat.get() : format.get());
// TikTok playlists and profiles, and Instagram profiles (`photos`), may hold photo posts: Images or Video
// for them (with Video (MP4)).
const photoList = () => isPlaylist() && (info.platform === 'tiktok' || !!info.photos);
const noSlides = () => isSlideshow() && slideshow.get() !== 'mp3' && slidePicker.picked()?.length === 0;

// The link and every option of the download the form describes now: the same key as a running or
// queued job means the form shows that download.
function formKey() {
  if (!info) return '';
  const clipText = $('clip-on').checked ? [$('clip-start').value, $('clip-end').value] : null;
  const ids = isPlaylist() ? playlist.selected().map((v) => v.id) : null;
  return JSON.stringify([link.url, kind(), format.get(), quality.get(), imageFormat.get(), slideshow.get(), slideshow.getSeconds(), slideshow.readTimes(), slidePicker.picked(), ids, clipText, subs.read(), speed.get(), muteOption.get(), fileName.get()]);
}

// The button says what will be saved: "Download MP4 · 1080p · ~45 MB", "Download 12 videos as MP3".
// While another download runs it queues instead ("Queue MP3"); for the running one its progress shows.
function setButton(state) {
  const selected = isPlaylist() ? playlist.selected().length : 0;
  const key = formKey();
  const running = runner.current();
  appRoot.classList.toggle('is-busy', !!running);
  appRoot.classList.toggle('is-running-shown', !!running && running.key === key);
  const queued = queue.has(key);
  button.disabled = state !== 'ready' || (isPlaylist() && !selected) || noSlides() || queued;
  button.classList.toggle('is-loading', state === 'loading' || state === 'updating');
  const f = format.get();
  const name = f.toUpperCase();
  const img = imageFormat.get().toUpperCase();
  let idle;
  let detail = '';
  if (isSound()) idle = 'Download MP3';
  else if (isSlideshow()) {
    const mode = slideshow.get();
    idle = noSlides() ? 'Select images to download' : slideshow.label();
    if (mode !== 'mp3' && !noSlides()) detail = [quality.label(), mode === 'images' && slideshow.ext() !== 'mp4' ? img : ''].filter(Boolean).join(' · ');
  } else if (isPlaylist()) {
    const noun = info.noun || (info.audioOnly ? 'track' : 'video'); // a music site's list, an Instagram profile's posts
    idle = !selected ? `Select ${noun}s to download` : f === 'image' ? `Download ${selected} thumbnail${selected === 1 ? '' : 's'}` : `Download ${selected} ${noun}${selected === 1 ? '' : 's'} as ${name}`;
    if (selected) detail = f === 'mp4' ? quality.label() : f === 'image' ? img : '';
  } else if (f === 'image') {
    idle = 'Download thumbnail';
    detail = img;
  } else {
    idle = `Download ${name}`;
    detail = [f === 'mp4' ? quality.label() : '', sizeEstimate.text()].filter(Boolean).join(' · ');
  }
  if (running && idle.startsWith('Download ')) idle = idle.replace('Download', 'Queue');
  if (queued) [idle, detail] = ['In the queue', ''];
  buttonLabel.textContent = { loading: 'Fetching info', updating: 'Updating engine' }[state] || idle;
  buttonDetail.textContent = detail;
}
const refresh = () => info && setButton('ready');

// Before a link has loaded only the link field and history show; the options then slide in.
function setEmpty(empty) {
  if (appRoot.classList.contains('is-empty') === empty) return;
  appRoot.classList.toggle('is-empty', empty);
  if (empty) return;
  for (const node of appRoot.querySelectorAll('.needs-info')) {
    node.classList.remove('enter');
    void node.offsetWidth;
    node.classList.add('enter');
  }
}

// "Update engine and retry": updates yt-dlp on the channel chosen in Settings, then runs the failed step again.
async function updateAndRetry(again) {
  urlInput.setError('');
  progress.hide();
  setButton('updating');
  await api.updateEngine().catch(() => {}); // a failed update still retries, which then says what is wrong
  again();
}

// Thumbnail hides quality and More options (their choices stay and come back with Video or Audio).
function setFormat(value) {
  subs.setFormat(value);
  showOptions();
  quality.updateSizes(); // known only for Video and Audio
  if (isPlaylist()) markPlaylist(playlist.ids(), false);
  setButton(info ? 'ready' : 'idle');
}

// Slideshows (Images, Video, Sound only; HD or Normal; picked slides) and sound pages (MP3) swap the
// video controls for their own options; anything else gets them back. More options holds speed,
// subtitles and clip for videos, seconds per slide (default and specific slides) for slideshow videos,
// Remove sound whenever a video is saved, and JPG or PNG whenever images are saved.
function showOptions() {
  const own = ownOptions();
  const f = format.get();
  const mode = slideshow.get();
  const listSlides = photoList() && f === 'mp4';
  const noVideo = own || f === 'image';
  // A thumbnail, slideshow images or photo posts in a list as images (a channel's picture and banner are always PNG).
  const images = isSlideshow() ? mode === 'images' : !isSound() && (f === 'image' || (listSlides && mode === 'images'));
  const savesVideo = isSlideshow() ? mode === 'video' : !own && f === 'mp4'; // Remove sound applies
  $('format').hidden = own;
  $('speed-section').hidden = noVideo;
  $('video-extras').hidden = noVideo && !savesVideo; // a slideshow video: only Remove sound in it
  quality.setHidden(isSlideshow() ? mode === 'mp3' : own || f !== 'mp4');
  imageFormat.setHidden(!images);
  muteOption.setHidden(!savesVideo); // before the slideshow hint, which says whether there is sound
  slideshow.setHidden(!isSlideshow() && !listSlides); // first: it shows or hides "Seconds per slide"
  moreOptions.setHidden(noVideo && !images && !savesVideo && !slideshow.secondsShown());
  slidePicker.setHidden(mode === 'mp3');
  fileName.setExtension(isSlideshow() ? slideshow.ext() : isSound() ? 'mp3' : ext());
}

// New info: its slideshow choices and slides, then the options that apply.
function setControls() {
  slideshow.show(isSlideshow() ? info : photoList() ? { list: true, photos: !!info.photos } : null);
  slidePicker.show(isSlideshow() ? info : null);
  showOptions();
}

// Clears what the last info showed (choices, list, options); the preview stays, and so does the progress
// of a download that still runs.
function clearShown(platform) {
  clearFieldErrors();
  if (runner.current()) progress.hideResult();
  else progress.hide();
  quality.reset(platform);
  fileName.reset();
  clip.reset();
  subs.reset();
  muteOption.reset();
  playlist.hide();
  channelImages.show(null);
  setControls();
}

async function load(d) {
  const id = ++fetchId; // results from an older link are dropped
  link = d;
  info = null;
  soundPage = null;
  soundChoice.show(null);
  clearShown(d?.platform);
  if (!d) {
    preview.hide();
    setEmpty(true);
    return setButton('idle');
  }
  urlInput.setError('');
  preview.showSkeleton();
  setButton('loading');
  const r = await api.fetchInfo(d.url);
  if (id !== fetchId) return;
  if (!r.ok) {
    preview.hide();
    setEmpty(true);
    // No engine update while a download uses the engine: a plain retry then.
    urlInput.setError(r.error, () => load(d), r.update && !runner.current() && (() => updateAndRetry(() => load(d))));
    return setButton('idle');
  }
  info = r.info;
  link = { ...d, url: info.url || d.url }; // the cleaned link (short links followed, tracking dropped)
  if (info.kind === 'sound') {
    soundPage = info;
    soundChoice.show(info);
    if (soundChoice.get() === 'browse') info = soundPage.videos;
  }
  present();
}

// Shows the fetched info: a video, playlist, slideshow, or sound page (its MP3, or its videos).
function present() {
  preview.show(info);
  if (format.setAudioOnly(!!info.audioOnly)) subs.setFormat(format.get()); // a song or podcast: MP3
  if (isPlaylist()) {
    // Same format, quality, subtitle and thumbnail choices for every item; no clip or custom name.
    fileName.reset('', true);
    subs.reset('playlist');
    quality.setAll(info.platform);
    playlist.show(info);
    channelImages.show(info); // channels and profiles only
  } else if (ownOptions()) {
    fileName.reset(info.title);
    if (isSlideshow()) quality.setAll(info.platform === 'tiktok' ? 'tiktok' : 'slides'); // HD or Normal for its images and video
  } else {
    fileName.reset(info.title);
    clip.reset(info.duration);
    subs.reset(info.subtitles);
    quality.set(info.platform, info.qualities);
  }
  setControls();
  setEmpty(false);
  setButton('ready');
}

// A sound page's choice: its MP3, or its videos as a playlist.
function setSoundMode(mode) {
  info = mode === 'browse' ? soundPage.videos : soundPage;
  clearShown(info.platform);
  present();
}

// A download of what the form shows (runner.js runs it now or queues it): its key, title and picture
// for the progress and the queue, and what the Download button says about it.
const job = (run, extra) => ({ key: formKey(), title: info.title, thumb: info.avatar || info.thumbnail || '', detail: [buttonLabel.textContent.replace(/^(Download|Queue) /, ''), buttonDetail.textContent].filter(Boolean).join(' · '), run, ...extra });

function startBatch() {
  const items = playlist.selected();
  if (!items.length) return;
  const image = thumbOnly();
  const f = format.get();
  // Photo posts in TikTok and Instagram lists: as images or a video with Video (MP4); with Thumbnail their images, with MP3 their sound.
  const slides = photoList() && f === 'mp4' ? { slideshow: slideshow.get(), seconds: slideshow.getSeconds() } : {};
  const opts = image
    ? { name: '', format: 'image', imageFormat: imageFormat.get() }
    : { quality: quality.get(), name: '', format: f, clip: null, subs: subs.read(), speed: speed.get(), mute: muteOption.get(), imageFormat: imageFormat.get(), ...slides };
  runner.submit(job(() => api.downloadBatch(items, opts), { batch: { ids: items.map((v) => v.id) } }));
}

// Playlist progress events carry { batch: { index, total, status } }: "3 of 12: Downloading video".
function onProgress(p) {
  if (p.batch) playlist.setStatus(p.batch, p.percent);
  if (p.paused) return progress.showPaused(api.resumeBatch, api.cancel);
  if (p.stage) progress.update({ ...p, stage: p.batch ? `${p.batch.index + 1} of ${p.batch.total}: ${p.stage}` : p.stage });
}

// Marks playlist rows downloaded before in the current format (unselecting them when first listed).
async function markPlaylist(ids, unselect) {
  playlist.markDownloaded((await api.downloaded(ids, kind())).map((d) => d.videoId), unselect);
}

async function start() {
  if (!info || button.disabled || runner.current()?.key === formKey()) return; // this exact download already runs or waits
  if (isPlaylist()) return startBatch();
  const image = thumbOnly();
  const c = image || ownOptions() ? { clip: null } : clip.read();
  if (c.error) return clip.focus();
  const t = slideshow.readTimes(); // [] unless a slideshow video's box has some
  if (t.error) return slideshow.focusTimes();
  const [dup] = await api.downloaded([info.id], kind());
  if (dup && !(await confirmDuplicate(dup))) return;
  const mode = slideshow.get();
  const opts = isSlideshow()
    ? { slideshow: mode, seconds: slideshow.getSeconds(), times: t.times, mute: muteOption.get(), name: fileName.get(), format: kind(), quality: quality.get(), imageFormat: imageFormat.get(), pick: mode === 'mp3' ? null : slidePicker.picked() }
    : isSound()
    ? { name: fileName.get(), format: 'mp3' }
    : image
      ? { name: fileName.get(), format: 'image', imageFormat: imageFormat.get() }
      : { quality: quality.get(), name: fileName.get(), format: format.get(), clip: c.clip, subs: subs.read(), speed: speed.get(), mute: muteOption.get() };
  const url = link.url;
  runner.submit(job(() => api.download(url, opts)));
}

// History rows: an unfinished download (Resume), a finished one again (Re-download), or removing an
// unfinished one (the running download's progress stays).
const historyJob = (item, detail, run) => ({ key: `${detail}:${item.id}`, title: item.title || item.name, thumb: thumbSrc(item), detail, run });
const resumeEntry = (item) => runner.submit(historyJob(item, 'Resume', () => api.resume(item.id)));
const removeEntry = async (id) => history.render(await api.discard(id));

settingsPanel.init();
const prefs = await api.getPrefs();
prefsToggles.init(prefs, (saved) => {
  Object.assign(prefs, saved);
  historyLock.setHidden(prefs.hideLock);
  if (document.documentElement.dataset.wide) document.documentElement.dataset.wide = prefs.wideLayout ? 'on' : 'off'; // desktop only (the preload sets it)
});
engineSettings.init(prefs); // not awaited: reading the version takes a moment
cookieSettings.init();
// Slideshow mode, picked slides, quality and JPG/PNG all change the hint, file extension and button.
const slideChanged = () => {
  showOptions(); // also redoes the slideshow hint
  refresh();
};
slideshow.init(prefs, slideChanged, () => ({ count: slidePicker.picked()?.length ?? null, picked: slidePicker.picked(), quality: quality.get(), image: imageFormat.get(), mute: muteOption.get() }));
slidePicker.init(slideChanged);
imageFormat.init(prefs, slideChanged);
$('quality-options').addEventListener('change', () => slideshow.update());
$('mute').addEventListener('change', () => slideshow.update());
soundChoice.init(setSoundMode);
channelImages.init((which) => {
  const url = link.url;
  const what = which === 'avatar' ? 'profile picture' : 'banner';
  runner.submit({ key: `${url} ${which}`, title: `${info.title} ${what}`, thumb: info.images[which] || '', detail: `PNG ${what}`, run: () => api.download(url, { format: 'image', channelImage: which, name: '' }) });
});
await soundSettings.init(prefs, (saved) => Object.assign(prefs, saved));
const settings = await api.getSettings();
folder.init(settings.saveDir);
history.init({ onResume: resumeEntry, onDiscard: removeEntry, onRedownload: (item) => runner.submit(historyJob(item, 'Download again', () => api.redownload(item.id))) });
// The lock first: a locked history with the PIN prompt hidden never shows "No downloads yet.", even on start.
const lockState = await api.lockState();
historyLock.setHidden(prefs.hideLock);
historyLock.set(lockState);
history.render(settings.history);
recovery.init(await api.savedQueue(), {
  onResume: () => runner.submit({ key: 'saved playlist', title: 'Playlist download', thumb: '', detail: 'Resume', run: () => api.resumeQueue() }),
  onDiscard: async () => history.render(await api.discardQueue()),
});
runner.init({
  prefs,
  shownKey: formKey,
  onStart: (j) => {
    playlist.startBatch(j.batch?.ids || []); // a resumed saved queue marks no rows of the list shown
    if (j.batch) recovery.hide(); // a new playlist download replaces the queue saved before a crash
  },
  onSettled: () => {
    setButton(info ? 'ready' : link ? 'loading' : 'idle');
    updatePrompt.check(); // it waits for the downloads to end
  },
  onUpdate: updateAndRetry,
});
progress.init({ onNewLink: urlInput.clear });
// Any changed option brings back the Download button in place of a finished download's result.
for (const type of ['change', 'input']) $('composer').addEventListener(type, (e) => !e.target.closest('#result, #url-section') && progress.dismissFinal());
pinSettings.init(lockState, async (state) => {
  historyLock.set(state);
  if (!state.locked) history.render((await api.getSettings()).history);
});
quality.init(prefs, sizeEstimate.forQuality);
quality.reset();
urlInput.init({ onChange: load, onSubmit: start });
api.onProgress(onProgress);
playlist.init({
  onChange: refresh,
  onMore: (offset) => api.playlistMore(info.url, offset),
  onAdded: (ids) => markPlaylist(ids, true),
});
format.init(prefs, setFormat);
subs.setFormat(format.get()); // the remembered format may be MP3
sizeEstimate.init(
  () => (info && !isPlaylist() && !ownOptions() && !thumbOnly() ? { info, quality: quality.get(), format: format.get() } : null),
  () => {
    quality.updateSizes(); // a clip changes every quality's size
    refresh();
  }
);
// Subtitles, speed and the file name are part of what a queued download is: the button follows them.
for (const id of ['more-options', 'filename-section']) {
  $(id).addEventListener('change', refresh);
  $(id).addEventListener('input', refresh);
}
speed.init(subs.setSpeed);
// A clip from later in the video gets no subtitles (their times are the whole video's).
for (const type of ['change', 'input']) $('clip-section').addEventListener(type, () => subs.setClip($('clip-on').checked && clip.range().start !== 0));
shortcuts.init({ onDownload: start });
button.addEventListener('click', start);
$('filename').addEventListener('keydown', (e) => e.key === 'Enter' && start());
startupCheck.done();
api.selfCheck().then(startupCheck.show);
updatePrompt.init(() => runner.current() || queue.count() > 0);
