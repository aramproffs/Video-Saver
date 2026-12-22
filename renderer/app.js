import './platform.js'; // first: on Android it sets up window.api before anything below runs
import { $ } from './lib/dom.js';
import * as urlInput from './components/url-input.js';
import * as extraLinks from './components/extra-links.js';
import * as preview from './components/preview.js';
import * as quality from './components/quality-picker.js';
import * as versionPicker from './components/version-picker.js';
import * as folder from './components/folder-picker.js';
import * as progress from './components/progress.js';
import * as history from './components/history.js';
import * as settingsPanel from './components/settings.js';
import * as fileName from './components/file-name.js';
import * as format from './components/format-picker.js';
import * as clip from './components/clip-inputs.js';
import * as chapterFiles from './components/chapter-files.js';
import * as mp3Details from './components/mp3-details.js';
import * as subs from './components/subtitle-options.js';
import * as moreOptions from './components/more-options.js';
import * as playlist from './components/playlist-list.js';
import { confirmDuplicate } from './components/duplicate-dialog.js';
import * as shortcuts from './components/shortcuts.js';
import * as speed from './components/speed-picker.js';
import * as muteOption from './components/mute-option.js';
import * as musicOption from './components/music-option.js';
import * as musicSettings from './components/music-settings.js';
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
import * as thumbQuality from './components/thumbnail-quality.js';
import * as soundChoice from './components/sound-choice.js';
import * as channelImages from './components/channel-images.js';
import * as cookieSettings from './components/cookie-settings.js';
import { thumbSrc } from './components/history-row.js';
import * as runner from './runner.js';
import * as queue from './components/queue.js';
import * as whenDone from './components/when-done.js';
import * as choiceSettings from './components/choice-settings.js';
import './components/wide-layout.js';
import * as updatePrompt from './components/update-prompt.js';
import * as backupSettings from './components/backup-settings.js';
import { showToast } from './components/toast.js';
import { clearFieldErrors } from './lib/field-errors.js';
const api = window.api;
const appRoot = $('app');
const button = $('download');
const buttonLabel = $('download-label');
const buttonDetail = $('download-detail');

let link = null; // { url, platform } of the current valid link
let info = null;
let own = null; // the first link's own info, while `info` is a list of several links (extra-links.js)
let fetchId = 0;

const isPlaylist = () => info?.kind === 'playlist';
const isSlideshow = () => info?.kind === 'slideshow';
const isSound = () => info?.kind === 'sound'; // a TikTok sound page, as its MP3 (not while browsing its videos)
const ownOptions = () => isSlideshow() || isSound(); // these replace the video controls
const isFile = () => info?.kind === 'file'; // a video, picture or sound on this device (the Files button)
const picture = () => isFile() && info.media === 'image'; // a picture file: saved as JPG or PNG, Original or Sharpened
const savedFormat = () => (picture() ? 'image' : format.get()); // the format, which a picture file has no choice of
let soundPage = null; // the loaded TikTok sound page; `info` is it or, while browsing, its videos
// The name a file gets when none is typed (Settings > File names; downloader/title.js).
const fileTitle = (i) => i.names?.[prefs.nameStyle] || i.title;
// What gets saved: 'mp4', 'mp3', 'image' (thumbnail only) or 'slideshow' (a photo post's images).
// History and duplicate checks use it too. One picked video of a carousel is an MP4.
const kind = () => (isSound() ? 'mp3' : isSlideshow() ? { images: { '': 'slideshow', mp4: 'mp4' }[slideshow.ext()] || 'image', video: 'mp4', mp3: 'mp3' }[slideshow.get()] : savedFormat());
const thumbOnly = () => format.get() === 'image' && !ownOptions();
const ext = () => (savedFormat() === 'image' ? imageFormat.get() : format.get());
// TikTok playlists and profiles, and Instagram profiles (`photos`), may hold photo posts: Images or Video
// for them (with Video (MP4)). So may several links (`posts`: how many are photo posts).
const photoList = (i = info) => i?.kind === 'playlist' && (i.links ? i.posts > 0 : i.platform === 'tiktok' || !!i.photos);
// What a list download saves: the rows picked in the list, or every one of several links.
const listItems = () => (info.links ? info.entries : playlist.selected());
const noSlides = () => isSlideshow() && slideshow.get() !== 'mp3' && slidePicker.picked()?.length === 0;

// The link and every option of the download the form describes now: the same key as a running or
// queued job means the form shows that download.
function formKey() {
  if (!info) return '';
  const clipText = $('clip-on').checked ? [$('clip-start').value, $('clip-end').value] : null;
  const ids = isPlaylist() ? listItems().map((v) => v.id) : null;
  return JSON.stringify([link.url, kind(), format.get(), quality.get(), versionPicker.get(), thumbQuality.get(), imageFormat.get(), slideshow.get(), slideshow.getSeconds(), slideshow.readTimes(), slideshow.readRange(), slidePicker.picked(), ids, clipText, subs.read(), speed.get(), muteOption.get(), musicOption.get(), fileName.get(), prefs.nameStyle, mp3Details.get(), chapterFiles.count()]);
}

// What More options changes in the saved file, for the button (and Up next): "2x", "no sound", "no music".
const changes = () => [!$('speed-section').hidden && speed.get() !== 1 && `${speed.get()}x`, muteOption.get() && 'no sound', musicOption.get() && 'no music'].filter(Boolean);

// The button says what will be saved: "Download MP4 · 1080p · ~45 MB", "Download 12 videos as MP3".
// While another download runs it queues instead ("Queue MP3"); for the running one its progress shows.
function setButton(state) {
  const selected = isPlaylist() ? listItems().length : 0;
  if (state === 'ready' && extraLinks.loading()) state = 'loading'; // another link bar's link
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
  const thumb = [thumbQuality.label(), img].filter(Boolean).join(' · ');
  let idle;
  let detail = '';
  if (isSound()) idle = 'Download MP3';
  else if (isSlideshow()) {
    const mode = slideshow.get();
    idle = noSlides() ? 'Select images to download' : slideshow.label();
    if (mode !== 'mp3' && !noSlides()) detail = [quality.label(), mode === 'images' && slideshow.ext() !== 'mp4' ? img : '', ...changes()].filter(Boolean).join(' · ');
  } else if (isPlaylist()) {
    const noun = info.noun || (info.audioOnly ? 'track' : 'video'); // a music site's list, an Instagram profile's posts
    idle = !selected ? `Select ${noun}s to download` : f === 'image' ? `Download ${selected} thumbnail${selected === 1 ? '' : 's'}` : `Download ${selected} ${noun}${selected === 1 ? '' : 's'} as ${name}`;
    if (selected) detail = [f === 'mp4' ? quality.label() : f === 'image' ? thumb : '', ...changes()].filter(Boolean).join(' · ');
  } else if (isFile()) {
    // A file on this device is saved, not downloaded: "Save MP4 · Sharpened (1080p) · ~120 MB", "Save PNG · Original".
    idle = `Save ${savedFormat() === 'image' ? img : name}`;
    detail = [picture() || f === 'mp4' ? quality.label() : thumbOnly() ? thumbQuality.label() : '', ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ');
  } else if (f === 'image') {
    idle = 'Download thumbnail';
    detail = thumb;
  } else {
    const chapters = chapterFiles.count();
    idle = chapters ? `Download ${chapters} chapters${f === 'mp3' ? ' as MP3' : ''}` : `Download ${name}`;
    detail = [f === 'mp4' ? versionPicker.label() || quality.label() : '', ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ');
  }
  if (running && /^(Download|Save) /.test(idle)) idle = idle.replace(/^(Download|Save)/, 'Queue');
  if (queued) [idle, detail] = ['In the queue', ''];
  buttonLabel.textContent = { loading: 'Fetching info', updating: 'Updating engine' }[state] || idle;
  buttonDetail.textContent = detail;
}
const refresh = () => {
  tellMoreOptions();
  if (info) setButton('ready');
};

// What is set in More options, next to its title while it is closed: "1.5x speed, no sound, clip".
function tellMoreOptions() {
  const clipped = $('clip-on').checked && !$('clip-section').hidden;
  const slides = isSlideshow() || photoList();
  const set = [
    versionPicker.label(),
    slides && slideshow.readRange().ranges && 'chosen slides',
    slides && slideshow.readTimes().times?.length && 'slide times',
    !$('speed-section').hidden && speed.get() !== 1 && `${speed.get()}x speed`,
    muteOption.get() && 'no sound',
    musicOption.get() && 'no music',
    subs.read() && !$('subs-section').hidden && !$('video-extras').hidden && 'subtitles',
    clipped && !$('video-extras').hidden && 'clip',
    chapterFiles.count() && 'a file per chapter',
    thumbOnly() && thumbQuality.label() && thumbQuality.label().toLowerCase(),
  ];
  $('more-set').textContent = info ? set.filter(Boolean).join(', ') : '';
}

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
  refresh(); // again() does nothing when another link was loaded meanwhile
}

// Thumbnail hides quality and More options (their choices stay and come back with Video or Audio).
function setFormat(value) {
  subs.setFormat(value);
  showOptions();
  quality.updateSizes(); // known only for Video and Audio
  if (isPlaylist()) markPlaylist(playlist.ids(), false);
  tellMoreOptions();
  setButton(info ? 'ready' : 'idle');
}

// Slideshows (Images, Video, Sound only; HD or Normal; picked slides) and sound pages (MP3) swap the
// video controls for their own options; anything else gets them back. More options holds the version for
// TikTok videos, speed, subtitles and clip for videos, seconds per slide (default and specific slides) for
// slideshow videos, Remove sound whenever a video is saved, Remove music for videos and MP3 (not slideshows), and JPG or
// PNG whenever images are saved (a thumbnail also Normal or Sharpened).
function showOptions() {
  const own = ownOptions();
  const f = savedFormat();
  const mode = slideshow.get();
  const listSlides = photoList() && f === 'mp4';
  const noVideo = own || f === 'image';
  // A thumbnail, slideshow images or photo posts in a list as images (a channel's picture and banner are always PNG).
  const images = isSlideshow() ? mode === 'images' : !isSound() && (f === 'image' || (listSlides && mode === 'images'));
  const savesVideo = isSlideshow() ? mode === 'video' : !own && f === 'mp4'; // Remove sound applies
  $('format').hidden = own || picture();
  $('speed-section').hidden = noVideo;
  $('video-extras').hidden = noVideo && !savesVideo; // a slideshow video: only Remove sound in it
  quality.setHidden(isSlideshow() ? mode === 'mp3' : own || (f !== 'mp4' && !picture()));
  versionPicker.setHidden(f !== 'mp4'); // single TikTok videos only (shown by present())
  thumbQuality.setHidden(own || f !== 'image' || picture());
  imageFormat.setHidden(!images);
  muteOption.setHidden(!savesVideo); // before the slideshow hint, which says whether there is sound
  musicOption.setHidden(noVideo);
  chapterFiles.setHidden(noVideo);
  mp3Details.setHidden(isPlaylist() || !info || kind() !== 'mp3');
  slideshow.setHidden(!isSlideshow() && !listSlides); // first: it shows or hides "Seconds per slide"
  moreOptions.setHidden(noVideo && !images && !savesVideo && !slideshow.secondsShown());
  slidePicker.setHidden(mode === 'mp3');
  fileName.setExtension(isSlideshow() ? slideshow.ext() : isSound() ? 'mp3' : ext());
  listNote();
}

// A list's photo posts saved as images with Sharpened CRF 20: pictures have no CRF, so they are sharpened.
// Links of different sites: what their resolution means for those that have only HD and Normal (startBatch).
function listNote() {
  const sharpened = /^sharpen/.test(quality.get());
  if (info?.links && info.mixed && !sharpened) quality.note(`TikTok videos and photo posts are saved in ${hdFor(quality.get()) === 'hd' ? 'HD' : 'Normal quality'}.`);
  else if (photoList()) quality.note(slideshow.get() === 'images' && quality.get() === 'sharpen20' ? 'Videos are saved with Sharpened CRF 20. Photo posts are saved as Sharpened images, since CRF 20 applies only to video.' : '');
  else if (info?.links) quality.note('');
}

// HD or Normal for a picked resolution: HD from 1080p up ("best" too).
const hdFor = (q) => (Number(q) < 1080 ? 'normal' : 'hd');

// New info: its slideshow choices and slides, then the options that apply.
function setControls() {
  slideshow.show(isSlideshow() ? info : photoList() ? { list: true, photos: !!info.photos, links: !!info.links } : null);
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
  versionPicker.show(null);
  fileName.reset();
  clip.reset();
  chapterFiles.reset();
  clip.setOff(false);
  mp3Details.show(null);
  subs.reset();
  muteOption.reset();
  musicOption.reset();
  speed.reset(); // like Remove sound, so no later download changes speed unseen
  playlist.hide();
  channelImages.show(null);
  setControls();
}

async function load(d) {
  const id = ++fetchId; // results from an older link are dropped
  if (openedOptions) $('more-options').open = openedOptions = false;
  link = d;
  info = own = null;
  soundPage = null;
  soundChoice.show(null);
  clearShown(d?.platform);
  if (!d) {
    api.cancelInfo(0); // the link that was still loading
    preview.hide();
    extraLinks.setBase(false);
    setEmpty(true);
    return setButton('idle');
  }
  urlInput.setError('');
  preview.showSkeleton();
  setButton('loading');
  const r = await api.fetchInfo(d.url);
  if (id !== fetchId) return;
  // Several links pasted together, and this one cannot be joined: the next one takes its place.
  const next = !(r.ok && extraLinks.isSingle(r.info)) && extraLinks.next(d.url, r);
  if (next) return urlInput.load(next);
  if (!r.ok) {
    link = null; // nothing is loading any more (the button, when a running download ends)
    preview.hide();
    extraLinks.setBase(false);
    setEmpty(true);
    // No engine update while a download uses the engine: a plain retry then.
    const again = () => id === fetchId && load(d); // not over a link pasted since
    urlInput.setError(r.error, again, r.update && !runner.current() && (() => updateAndRetry(again)), { error: r.error, detail: r.detail });
    return setButton('idle');
  }
  info = own = r.info;
  link = { ...d, url: info.url || d.url }; // the cleaned link (short links followed, tracking dropped)
  if (info.kind === 'sound') {
    soundPage = info;
    soundChoice.show(info);
    if (soundChoice.get() === 'browse') info = soundPage.videos;
  }
  present();
  extraLinks.setBase(extraLinks.isSingle(own));
  if (extraLinks.infos().length) combine(); // links already in the other bars join the new one
}

// Several link bars (Settings > Accessibility): with a second link loaded, the form describes a list of them all, with
// a playlist's options (each video falls back to its own next best quality); their previews stay in their bars.
function combine() {
  if (!own) return; // the first link is loading or gone
  progress.dismissFinal();
  const all = [...new Map([own, ...extraLinks.infos()].map((i) => [i === own ? link.url : i.url, i]))];
  const was = info.links ? info : null;
  if (all.length < 2) {
    if (was) (info = own), present();
    return refresh();
  }
  const infos = all.map(([, i]) => i);
  const posts = infos.filter((i) => i.kind === 'slideshow');
  const hd = infos.filter((i) => i.platform === 'tiktok' || i.kind === 'slideshow').length; // these have HD and Normal, the others resolutions
  const platform = infos.every((i) => i.platform === own.platform) ? own.platform : 'other';
  const entries = all.map(([url, i]) => ({ id: i.id, url, title: i.title, hd: i.platform === 'tiktok' || i.kind === 'slideshow' }));
  info = {
    kind: 'playlist', links: true, platform, title: `${all.length} links`, thumbnail: own.thumbnail, entries,
    posts: posts.length,
    photos: posts.length > 0 && !posts.some((i) => i.sound),
    mixed: hd > 0 && hd < all.length,
    qualitySet: platform === 'tiktok' ? 'tiktokList' : hd === all.length ? 'slides' : platform,
    audioOnly: infos.every((i) => i.audioOnly),
    noun: posts.length ? 'post' : '',
  };
  present(was);
}

// Several links were pasted with one bar, and all are wanted: the others join the first one. When that is a list or failed,
// it is read once more, so the next one takes its place (load()).
function loadAll(links) {
  const loading = link && !own;
  extraLinks.loadAll(links);
  if (!loading && !extraLinks.isSingle(own)) urlInput.load(links[0], true);
}

// Shows the fetched info: a video, playlist, slideshow, or sound page (its MP3, or its videos).
// was: the list of links shown before another one joined it, whose choices stay.
function present(was) {
  preview.show(info.links ? own : info);
  if (format.setAudioOnly(!!info.audioOnly, isFile() ? 'file' : 'link', !!info.noPicture)) subs.setFormat(format.get()); // an audio-only link (a podcast) or sound file: MP3
  if (info.links) {
    mp3Details.show(null);
    if (!was) {
      fileName.reset('', true);
      clip.reset();
      chapterFiles.reset();
      clip.setOff(false);
      versionPicker.show(null);
      subs.reset('playlist');
    }
    if (was?.qualitySet !== info.qualitySet) quality.setAll(info.qualitySet);
  } else if (isPlaylist()) {
    // Same format, quality, subtitle and thumbnail choices for every item; no clip or custom name.
    fileName.reset('', true);
    subs.reset('playlist');
    quality.setAll(info.platform === 'tiktok' ? 'tiktokList' : info.platform); // TikTok's HD and Normal, else resolutions
    playlist.show(info);
    channelImages.show(info); // channels and profiles only
  } else if (ownOptions()) {
    fileName.reset(fileTitle(info));
    mp3Details.show(info.tags);
    if (isSlideshow()) quality.setAll(info.platform === 'tiktok' ? 'tiktokSlides' : 'slides'); // HD or Normal for its images and video (TikTok: also Sharpened)
  } else {
    fileName.reset(fileTitle(info));
    clip.reset(info.duration, info);
    chapterFiles.reset(info);
    clip.setOff(false);
    mp3Details.show(info.tags); // none for a file on this device, which has its own
    subs.reset(info.subtitles);
    quality.set(info.platform, info.qualities);
    versionPicker.show(info.versions, quality.get()); // TikTok only
  }
  if (was && photoList(was) === photoList()) showOptions();
  else setControls();
  setEmpty(false);
  tellMoreOptions();
  tellSaved();
  setButton('ready');
}

// Whether the loaded video, post or sound is in the history already (not for lists, whose rows say it, or a file on this
// device); asked again whenever the history changes.
async function tellSaved() {
  const shown = own;
  const id = shown && shown.kind !== 'playlist' && shown.kind !== 'file' ? shown.id : '';
  const copy = id ? await api.savedCopy(id).catch(() => null) : null;
  if (shown && shown === own) preview.setSaved(copy);
}

// A sound page's choice: its MP3, or its videos as a playlist.
function setSoundMode(mode) {
  info = mode === 'browse' ? soundPage.videos : soundPage;
  clearShown(info.platform);
  present();
}

// A download of what the form shows (runner.js runs it now or queues it): its key, title and picture
// for the progress and the queue, and what the Download button says about it.
// save: the call that runs it, as plain data: Up next is kept when the app closes (queue.js).
const CALLS = {
  download: (s) => api.download(s.url, s.opts),
  batch: (s) => api.downloadBatch(s.items, s.opts),
  resume: (s) => api.resume(s.id),
  redownload: (s) => api.redownload(s.id),
};
const runJob = (save) => () => CALLS[save.call](save);
const job = (save, extra) => ({ key: formKey(), title: info.title, thumb: info.avatar || info.thumbnail || '', detail: [buttonLabel.textContent.replace(/^(Download|Queue|Save) /, ''), buttonDetail.textContent].filter(Boolean).join(' · '), site: $('badge').textContent, run: runJob(save), save, ...extra });

// An MP3's title, artist and cover for a download's opts.
const tags = () => ({ tags: mp3Details.get() });

// Remove music for a download's opts, with the model's memory setting (Settings > Music remover).
const music = () => ({ music: musicOption.get(), musicReset: prefs.musicReset });

async function startBatch() {
  if (!listItems().length) return;
  // A list's photo posts: their slides and seconds by number.
  const times = slideshow.readTimes();
  const range = slideshow.readRange();
  if (times.error || range.error) return slideshow.focusError();
  const image = thumbOnly();
  const f = format.get();
  // Photo posts in TikTok and Instagram lists: as images or a video with Video (MP4); with Thumbnail their images, with MP3 their sound.
  const slides = photoList() && f === 'mp4' ? { slideshow: slideshow.get(), seconds: slideshow.getSeconds(), times: times.times, ranges: range.ranges } : {};
  // A list's Sharpened or Sharpened CRF 20: each video is HD's version sharpened, each photo post HD's pictures sharpened.
  const q = quality.get();
  const sharpen = q === 'sharpen' || q === 'sharpen20' ? q : '';
  const names = prefs.nameStyle;
  const opts = image
    ? { name: '', names, format: 'image', imageFormat: imageFormat.get(), quality: thumbQuality.get() }
    : { quality: sharpen ? 'hd' : q, version: sharpen, name: '', names, format: f, clip: null, subs: subs.read(), speed: speed.get(), mute: muteOption.get(), ...music(), ...tags(), imageFormat: imageFormat.get(), ...slides };
  const { links, mixed } = info;
  // Links of different sites: TikTok videos and photo posts have HD and Normal in place of a resolution.
  const items = listItems().map(({ hd, ...v }) => (mixed && hd && !image ? { ...v, opts: { quality: hdFor(q) } } : v));
  const asked = job({ call: 'batch', items, opts }, { batch: { links, noun: info.noun || (info.audioOnly ? 'track' : 'video'), ids: items.map((v) => v.id), rows: items.map((v) => v.row) } }); // before the question, as in start()
  if (links) {
    const format = kind();
    const pick = (v) => (format === 'mp3' ? '' : opts.version || v.opts?.quality || opts.quality);
    const dups = (await Promise.all(items.map((v) => api.downloaded([v.id], format, pick(v))))).flatMap((d) => d.slice(0, 1));
    if (dups.length && !(await confirmDuplicate(dups[0], dups.length === 1 ? 'one of these links' : `${dups.length} of these links`))) return;
  }
  runner.submit(asked);
}

// Playlist progress events carry { batch: { index, total, status } }: "3 of 12: Downloading video".
function onProgress(p) {
  if (p.batch) playlist.setStatus(p.batch, p.percent);
  if (p.paused) return progress.showPaused(api.resumeBatch, api.cancel);
  const list = p.batch?.total > 1 && prefs.listProgress ? { ...p.batch, noun: runner.current()?.batch?.noun || 'video' } : null;
  if (p.stage) progress.update({ ...p, list, stage: p.batch ? `${p.batch.index + 1} of ${p.batch.total}: ${p.stage}` : p.stage });
}

// Marks playlist rows downloaded before in the current format (unselecting them when first listed).
async function markPlaylist(ids, unselect) {
  playlist.markDownloaded((await api.downloaded(ids, kind())).map((d) => d.videoId), unselect, ids);
}

async function start() {
  if (!info || button.disabled || runner.current()?.key === formKey()) return; // this exact download already runs or waits
  if (isPlaylist()) return startBatch();
  const image = thumbOnly();
  const c = image || ownOptions() || picture() ? { clip: null } : clip.read();
  if (c.error) return clip.focus();
  const t = slideshow.readTimes(); // [] unless a slideshow video's box has some
  if (t.error) return slideshow.focusError();
  // A video saved before counts only in the same quality (or TikTok version): another one is a new file. A file on
  // this device is simply saved again.
  // A photo post's images or video count only in the same HD, Normal or Sharpened.
  const pick = isSlideshow() ? (slideshow.get() === 'mp3' ? '' : quality.get()) : image ? thumbQuality.get() : kind() === 'mp4' && !ownOptions() ? versionPicker.get() || quality.get() : '';
  const mode = slideshow.get();
  const names = prefs.nameStyle;
  const opts = isSlideshow()
    ? { slideshow: mode, seconds: slideshow.getSeconds(), times: t.times, mute: muteOption.get(), name: fileName.get(), names, format: kind(), quality: quality.get(), imageFormat: imageFormat.get(), pick: mode === 'mp3' ? null : slidePicker.picked(), ...tags() }
    : isSound()
    ? { name: fileName.get(), format: 'mp3', ...tags() }
    : isFile()
    ? { quality: image ? thumbQuality.get() : quality.get(), name: fileName.get(), format: kind(), imageFormat: imageFormat.get(), clip: c.clip, speed: speed.get(), mute: muteOption.get(), ...music() }
    : image
      ? { name: fileName.get(), names, format: 'image', imageFormat: imageFormat.get(), quality: thumbQuality.get() }
      : { quality: quality.get(), version: versionPicker.get(), name: fileName.get(), names, format: format.get(), clip: c.clip, chapters: chapterFiles.count() > 0, subs: subs.read(), speed: speed.get(), mute: muteOption.get(), ...music(), ...tags() };
  const url = link.url;
  const what = isSound() ? 'this sound' : isSlideshow() ? 'this post' : { mp3: 'this as MP3', image: 'this thumbnail' }[kind()] || 'this video';
  const asked = job({ call: 'download', url, opts, info: { id: info.id, title: info.title } }); // before the question: a link shared to the app meanwhile loads behind it
  const [dup] = isFile() || opts.chapters ? [] : await api.downloaded([info.id], kind(), pick);
  if (dup && !(await confirmDuplicate(dup, what))) return;
  runner.submit(asked);
}

// History rows: an unfinished download (Resume), a finished one again (Re-download), or removing an
// unfinished one (the running download's progress stays).
const historyJob = (item, detail, call) => ({ key: `${detail}:${item.id}`, title: item.title || item.name, thumb: thumbSrc(item), detail, site: item.platform, run: runJob({ call, id: item.id }), save: { call, id: item.id } });
const resumeEntry = (item) => runner.submit({ ...historyJob(item, 'Resume', 'resume'), once: true });
const removeEntry = async (id) => {
  queue.drop(`Resume:${id}`); // its Resume waiting in Up next
  history.render(await api.discard(id));
};

settingsPanel.init();
const prefs = await api.getPrefs();
prefsToggles.init(prefs, (saved) => {
  Object.assign(prefs, saved);
  historyLock.setHidden(prefs.hideLock);
  history.setSaving(prefs.saveHistory);
  urlInput.setFilesButton(prefs.filesButton);
  extraLinks.setEnabled(prefs.multiLinks);
  mp3Details.setMore(prefs.mp3Details);
  refresh();
  if (document.documentElement.dataset.wide) document.documentElement.dataset.wide = prefs.wideLayout ? 'on' : 'off'; // desktop only (the preload sets it)
});
mp3Details.setMore(prefs.mp3Details);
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
thumbQuality.init(prefs, refresh);
$('quality-options').addEventListener('change', () => {
  slideshow.update();
  listNote();
  versionPicker.sync(quality.get()); // before the Download button reads it (size-estimate's listener)
});
$('mute').addEventListener('change', () => slideshow.update());
soundChoice.init(setSoundMode);
channelImages.init((which) => {
  const url = link.url;
  const what = which === 'avatar' ? 'profile picture' : 'banner';
  const save = { call: 'download', url, opts: { format: 'image', channelImage: which, name: '' }, info: { title: info.title } };
  runner.submit({ key: `${url} ${which}`, title: `${info.title} ${what}`, thumb: info.images[which] || '', detail: `PNG ${what}`, run: runJob(save), save });
});
await soundSettings.init(prefs, (saved) => Object.assign(prefs, saved));
musicSettings.init(prefs, (saved) => Object.assign(prefs, saved));
choiceSettings.init(prefs, (saved) => {
  Object.assign(prefs, saved);
  if (saved.textSize) api.setTextSize(saved.textSize);
  // The name shown follows, unless one was typed.
  if (!saved.nameStyle || !info || isPlaylist() || fileName.get()) return;
  fileName.reset(fileTitle(info));
  refresh();
});
const settings = await api.getSettings();
folder.init(settings.saveDir);
// "Re-download as…": its link in the form (the next free link bar, with several), to choose again.
const chooseAgain = (item) => {
  urlInput.receive(item.url);
  $('url-section').scrollIntoView({ block: 'nearest' });
};
// "Trim or edit…": a saved file in the form, as picked with Files, with More options open (clip, speed...) until another link is loaded.
let openedOptions = false;
async function editFile(item) {
  if (document.documentElement.dataset.platform === 'android') showToast('Opening the file…'); // it is copied first
  const f = await api.editFile(item.file).catch(() => null);
  if (!f) return showToast('This file could not be opened. It may have been moved or renamed.');
  urlInput.loadFile(f);
  openedOptions = !$('more-options').open;
  $('more-options').open = true;
  $('url-section').scrollIntoView({ block: 'nearest' });
}
history.init({ onEdit: editFile, onRenamed: progress.renamed, onChanged: tellSaved, onResume: resumeEntry, onDiscard: removeEntry, onChoose: chooseAgain, onRedownload: (item) => runner.submit(historyJob(item, /^file:/i.test(item.url || '') ? 'Save again' : 'Download again', 'redownload')) });
// The lock first: a locked history with the PIN prompt hidden never shows "Nothing saved yet", even on start.
const lockState = await api.lockState();
historyLock.setHidden(prefs.hideLock);
historyLock.set(lockState);
history.setSaving(prefs.saveHistory);
history.render(settings.history);
recovery.init(await api.savedQueue(), {
  onResume: () => runner.submit({ key: 'saved playlist', title: 'List download', thumb: '', detail: 'Resume', once: true, batch: { ids: [] }, run: () => api.resumeQueue() }),
  onDiscard: async () => history.render(await api.discardQueue()),
});
runner.init({
  prefs,
  shownKey: formKey,
  onStart: (j) => {
    playlist.startBatch(j.batch?.ids || [], j.batch?.rows); // a resumed saved queue marks no rows of the list shown
    if (j.batch) recovery.hide(); // a new playlist download replaces the queue saved before a crash
    queue.setListRuns(!!j.batch);
  },
  onSettled: () => {
    setButton(info ? 'ready' : link ? 'loading' : 'idle');
    updatePrompt.check(); // it waits for the downloads to end
    engineSettings.setBusy(runner.busy()); // no engine update while it is in use
  },
  // Nothing runs or waits any more: "When everything is finished" (desktop).
  onIdle: async (canceled) => {
    const shutsDown = !canceled && whenDone.chosen() === 'shutdown';
    const ended = whenDone.finished(canceled);
    queue.setListRuns(false);
    if (shutsDown) queue.keep(true); // what failed waits in Up next at the next start
    await ended;
    queue.keep();
  },
  onUpdate: updateAndRetry,
  runJob,
});
queue.restore(await api.savedUpNext().catch(() => []), runJob); // Up next of the last session
preview.init({ onCancel: urlInput.clear });
progress.init({ onNewLink: () => (extraLinks.reset(), urlInput.clear()) });
// Any changed option brings back the Download button in place of a finished download's result.
for (const type of ['change', 'input']) $('composer').addEventListener(type, (e) => !e.target.closest('#result, #url-section, #extra-links, #queue') && progress.dismissFinal());
pinSettings.init(lockState, async (state) => {
  historyLock.set(state);
  tellSaved();
  if (!state.locked) history.render((await api.getSettings()).history);
});
quality.init(prefs, sizeEstimate.forQuality);
quality.reset();
versionPicker.init(sizeEstimate.forQuality);
extraLinks.init({
  onChange: combine,
  onSubmit: start,
  isTaken: (url, i) => url === link?.url || (!!i && !!own && extraLinks.sameVideo({ ...own, url: link.url }, i)),
  onUpdate: (again) => !runner.current() && (() => updateAndRetry(again)), // no engine update while a download uses it
});
extraLinks.setEnabled(prefs.multiLinks);
urlInput.init({ onChange: load, onSubmit: start, onIncoming: extraLinks.add, onClear: extraLinks.take, onSeveral: extraLinks.split, onAll: loadAll, onSame: extraLinks.pour });
urlInput.setFilesButton(prefs.filesButton);
api.onProgress(onProgress);
playlist.init({
  onChange: refresh,
  onMore: (offset) => api.playlistMore(info.url, offset),
  onAdded: (ids) => markPlaylist(ids, true),
});
format.init(prefs, setFormat);
subs.setFormat(format.get()); // the remembered format may be MP3
sizeEstimate.init(
  () => (info && !isPlaylist() && !ownOptions() && !thumbOnly() && !picture() ? { info, quality: versionPicker.get() || quality.get(), format: format.get() } : null),
  () => {
    quality.updateSizes(); // a clip changes every quality's size
    versionPicker.updateSizes();
    refresh();
  }
);
// Subtitles, speed and the file name are part of what a queued download is: the button follows them.
for (const id of ['more-options', 'filename-section', 'mp3-details']) {
  $(id).addEventListener('change', refresh);
  $(id).addEventListener('input', refresh);
}
speed.init(subs.setSpeed);
// A clip from later in the video gets no subtitles (their times are the whole video's).
// Nor do a video's chapters as files, and those leave no clip.
const clipSubs = () => subs.setClip(chapterFiles.count() ? 'chapters' : $('clip-on').checked && clip.range().start !== 0);
for (const type of ['change', 'input']) $('clip-section').addEventListener(type, clipSubs);
$('chapters-on').addEventListener('change', () => {
  clip.setOff($('chapters-on').checked);
  clipSubs();
  refresh();
});
shortcuts.init({ onDownload: start, onPaste: urlInput.paste, onOpenFile: urlInput.pick, onSearch: history.focusSearch });
// The tray menu (desktop): Paste link and Pause or Resume.
api.onTray?.((command, text) => {
  if (command === 'pause') progress.pressPause();
  else if (!document.querySelector('dialog[open]')) urlInput.receive(text);
});
button.addEventListener('click', start);
for (const id of ['filename', 'mp3-title', 'mp3-artist']) $(id).addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && start()); // not the Enter that picks a Japanese or Chinese word
startupCheck.done();
api.selfCheck().then(startupCheck.show);
updatePrompt.init(runner.busy);
backupSettings.init(runner.busy);
