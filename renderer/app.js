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
import * as formState from './lib/form-state.js';
import { formatDuration } from './lib/time.js';
import * as subFiles from './components/subtitle-files.js';
import * as language from './components/language-picker.js';
import * as everywhere from './components/everywhere-option.js';
import * as volume from './components/volume-option.js';
import * as ownList from './components/own-list.js';
import * as recorder from './components/recorder.js';
import * as hotkeySettings from './components/hotkey-settings.js';
import * as crop from './components/crop-option.js';
import * as burnLook from './components/burn-look.js';
import * as subLook from './lib/sub-look.js';
import * as player from './components/player.js';
const api = window.api;
const appRoot = $('app');
const button = $('download');
const buttonLabel = $('download-label');
const buttonDetail = $('download-detail');
const wraps = new ResizeObserver(() => button.classList.toggle('is-wrapped', buttonDetail.offsetTop >= buttonLabel.offsetTop + buttonLabel.offsetHeight)); // base.css: .btn-detail
for (const el of [button, buttonLabel, buttonDetail]) wraps.observe(el);

let link = null; // { url, platform } of the current valid link
let info = null;
let own = null; // the first link's own info, while `info` is a list of several links (extra-links.js)
let fetchId = 0;

const isPlaylist = () => info?.kind === 'playlist';
const isSlideshow = () => info?.kind === 'slideshow';
const isSound = () => info?.kind === 'sound'; // a TikTok sound page, as its MP3 (not while browsing its videos)
const ownOptions = () => isSlideshow() || isSound(); // these replace the video controls
const isFile = () => info?.kind === 'file'; // a video, picture or sound on this device (the Files button)
const isFiles = () => info?.own === 'files'; // several of them, as a list (own-list.js)
const picture = () => (isFile() || isFiles()) && info.media === 'image'; // pictures: saved as JPG or PNG, Original or Sharpened
const savedFormat = () => (picture() ? 'image' : format.get()); // the format, which a picture file has no choice of
let soundPage = null; // the loaded TikTok sound page; `info` is it or, while browsing, its videos
// The name a file gets when none is typed (Settings > File names; downloader/title.js).
const fileTitle = (i) => i.names?.[prefs.nameStyle] || i.title;
// What gets saved: 'mp4', 'mp3', 'image' (thumbnail only) or 'slideshow' (a photo post's images).
// History and duplicate checks use it too. One picked video of a carousel is an MP4.
const kind = () => (isSound() ? 'mp3' : isSlideshow() ? { images: { '': 'slideshow', mp4: 'mp4' }[slideshow.ext()] || 'image', video: 'mp4', mp3: 'mp3' }[slideshow.get()] : savedFormat());
const thumbOnly = () => format.get() === 'image' && !ownOptions();
const subsOnly = () => format.get() === 'subs' && !ownOptions();
const ext = () => (savedFormat() === 'image' ? imageFormat.get() : subsOnly() ? subFiles.as() : clip.gif() ? 'gif' : format.get());
const recordable = () => !!info?.live && /^mp[34]$/.test(format.get()); // a live stream: recorded (recorder.js)
// TikTok playlists and profiles, and Instagram profiles (`photos`), may hold photo posts: Images or Video
// for them (with Video (MP4)). So may several links (`posts`: how many are photo posts).
// Of a pasted list it is known only once each is downloaded: whether their sites have them.
const photoList = (i = info) => i?.kind === 'playlist' && (i.own ? !!i.mayHavePhotos : i.links ? i.posts > 0 : i.platform === 'tiktok' || !!i.photos);
// What a list download saves: the rows picked in the list, or every one of several links.
const listItems = () => (info.links ? info.entries : playlist.selected());
const noSlides = () => isSlideshow() && slideshow.get() !== 'mp3' && slidePicker.picked()?.length === 0;

// The link and every option of the download the form describes now: the same key as a running or
// queued job means the form shows that download.
function formKey() {
  if (!info) return '';
  const clipText = $('clip-on').checked ? [$('clip-start').value, $('clip-end').value, clip.count() ? [$('parts-state').value.replace(/,\d+\]$/, ''), clip.joined()] : null, clip.fades()] : null;
  const ids = isPlaylist() ? listItems().map((v) => v.id).sort() : null; // also in another order they are the same
  return JSON.stringify([link.url, kind(), format.get(), quality.get(), versionPicker.get(), thumbQuality.get(), imageFormat.get(), slideshow.get(), slideshow.getSeconds(), slideshow.readTimes(), slideshow.readRange(), slidePicker.picked(), ids, clipText, subs.read(), speed.get(), muteOption.get(), musicOption.get(), fileName.get(), prefs.nameStyle, mp3Details.get(), chapterFiles.count(), language.get(), everywhere.get(), volume.get(), clip.gif(), crop.get(), subsOnly() && [subFiles.as(), subFiles.picked().map((l) => l.code)]]);
}

const burns = () => !$('video-extras').hidden && !$('subs-section').hidden && subs.read()?.mode === 'burn';
// What More options changes in the saved file, for the button (and Up next): "2x", "no sound", "no music".
const changes = () => [crop.label(), !$('speed-section').hidden && speed.get() !== 1 && `${speed.get()}x`, language.label(), burns() && 'subtitles in the video', muteOption.get() && 'no sound', musicOption.get() && 'no music', everywhere.get() && 'opens everywhere'].filter(Boolean);

// The button says what will be saved: "Download MP4 · 1080p · ~45 MB", "Download 12 videos as MP3".
// While another download runs it queues instead ("Queue MP3"); for the running one its progress shows.
function setButton(state) {
  const selected = isPlaylist() ? listItems().length : 0;
  if (state === 'ready' && extraLinks.loading()) state = 'loading'; // another link bar's link
  const key = formKey();
  const running = runner.current();
  appRoot.classList.toggle('is-busy', !!running);
  appRoot.classList.toggle('is-running-shown', !!running && running.key === key);
  const recording = recorder.has(key);
  const queued = queue.has(key) || recording;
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
  } else if (isPlaylist() && isFiles()) {
    const what = picture() ? 'picture' : 'file';
    idle = !selected ? `Select ${what}s to save` : `Save ${selected} ${what}${selected === 1 ? '' : 's'} as ${f === 'image' || picture() ? img : name}`;
    if (selected) detail = [picture() || f === 'mp4' ? quality.label() : f === 'image' ? thumbQuality.label() : '', ...changes()].filter(Boolean).join(' · ');
  } else if (isPlaylist()) {
    const noun = info.noun || (info.audioOnly ? 'track' : 'video'); // a music site's list, an Instagram profile's posts
    idle = !selected ? `Select ${noun}s to download` : f === 'subs' ? `Download ${subFiles.as() === 'txt' ? 'the text' : 'subtitles'} of ${selected} ${noun}${selected === 1 ? '' : 's'}` : f === 'image' ? `Download ${selected} thumbnail${selected === 1 ? '' : 's'}` : `Download ${selected} ${noun}${selected === 1 ? '' : 's'} as ${name}`;
    if (selected) detail = [f === 'mp4' ? quality.label() : f === 'image' ? thumb : '', ...changes()].filter(Boolean).join(' · ');
  } else if (isFile()) {
    // A file on this device is saved, not downloaded: "Save MP4 · Sharpened (1080p) · ~120 MB", "Save PNG · Original".
    idle = `Save ${savedFormat() === 'image' ? img : name}`;
    detail = [picture() || f === 'mp4' ? quality.label() : thumbOnly() ? thumbQuality.label() : '', ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ');
  } else if (f === 'image') {
    idle = 'Download thumbnail';
    detail = thumb;
  } else if (f === 'subs') {
    const n = subFiles.picked().length;
    const what = subFiles.as() === 'txt' ? 'text' : 'subtitle';
    idle = n === 1 ? `Download ${what === 'text' ? 'the text' : 'the subtitles'}` : `Download ${n || ''} ${what} files`.replace('  ', ' ');
  } else if (info?.live) {
    idle = `Record ${name}`;
    detail = f === 'mp4' ? quality.label() : '';
  } else {
    const chapters = chapterFiles.count();
    idle = chapters ? `Download ${chapters} chapters${f === 'mp3' ? ' as MP3' : ''}` : `Download ${name}`;
    detail = [f === 'mp4' ? versionPicker.label() || quality.label() : '', ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ');
  }
  // Several parts of one video or sound: each a file, or all in one.
  const parts = isPlaylist() || ownOptions() || recordable() || !/^mp[34]$/.test(f) ? 0 : clip.count();
  if (parts > 1) {
    idle = `${isFile() ? 'Save' : 'Download'} ${parts} parts as ${clip.joined() ? 'one ' : ''}${name}`;
    detail = [f === 'mp4' ? versionPicker.label() || quality.label() : '', clip.length() > 0 && formatDuration(clip.length()), ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ');
  }
  // A clip as a GIF, of a link or a file.
  if (clip.gif() && !isPlaylist()) {
    const { start: a, end: b } = clip.range();
    [idle, detail] = [`${isFile() ? 'Save' : 'Download'} GIF`, [a != null && b > a && formatDuration(b - a), ...changes(), sizeEstimate.text()].filter(Boolean).join(' · ')];
  }
  if (running && /^(Download|Save) /.test(idle)) idle = idle.replace(/^(Download|Save)/, 'Queue');
  if (queued) [idle, detail] = [recording ? 'Recording' : 'In the queue', ''];
  buttonLabel.textContent = { loading: 'Fetching info', updating: 'Updating engine' }[state] || idle;
  buttonDetail.textContent = detail;
}
const refresh = () => {
  if (info) setButton('ready');
};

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
  if (info) moreOptions.apply(); // kept ones that did not apply to the other format
  quality.updateSizes(); // known only for Video and Audio
  markAgain();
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
  const live = !!info?.live;
  const noVideo = own || f === 'image' || f === 'subs' || live;
  clip.setVideo(f === 'mp4' && !isPlaylist() && !own, f === 'mp3');
  const gif = clip.gif();
  // A thumbnail, slideshow images or photo posts in a list as images (a channel's picture and banner are always PNG).
  const images = isSlideshow() ? mode === 'images' : !isSound() && (f === 'image' || (listSlides && mode === 'images'));
  const savesVideo = isSlideshow() ? mode === 'video' : !own && !live && !gif && f === 'mp4'; // Remove sound applies
  const savesMp3s = isPlaylist() && f === 'mp3' && (info.entries.length > 1 || info.hasMore); // Same volume applies
  format.setHidden(own || picture());
  subFiles.setHidden(own || f !== 'subs');
  language.setHidden(noVideo);
  everywhere.setHidden(f !== 'mp4' || gif || !(isFile() || isFiles()) || info.media !== 'video');
  volume.setHidden(!savesMp3s);
  $('speed-section').hidden = noVideo;
  crop.setHidden(!prefs.cropOption || noVideo || f !== 'mp4' || isPlaylist() || !info || (isFile() && info.media !== 'video')); // one video
  $('video-extras').hidden = noVideo && !savesVideo; // a slideshow video: only Remove sound in it
  quality.setHidden(isSlideshow() ? mode === 'mp3' : own || (gif && !isFile()) || (f !== 'mp4' && !picture()));
  versionPicker.setHidden(f !== 'mp4'); // single TikTok videos only (shown by present())
  thumbQuality.setHidden(own || f !== 'image' || picture());
  imageFormat.setHidden(!images);
  muteOption.setHidden(!savesVideo); // before the slideshow hint, which says whether there is sound
  musicOption.setHidden(noVideo || gif);
  musicOption.setSource(!isPlaylist() && info && (info.listen || (isFile() && info.media !== 'image')) ? link?.url : '', () => ($('clip-on').checked ? clip.range().start || 0 : Math.max(0, (info.duration || 0) / 3 - 2.5)), language.get);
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
  if ((info?.links || info?.own) && info.mixed && !sharpened) quality.note(`TikTok videos and photo posts are saved in ${hdFor(quality.get()) === 'hd' ? 'HD' : 'Normal quality'}.`);
  else if (photoList()) quality.note(slideshow.get() === 'images' && quality.get() === 'sharpen20' ? 'Videos are saved with Sharpened CRF 20. Photo posts are saved as Sharpened images, since CRF 20 applies only to video.' : '');
  else if (info?.links || info?.own) quality.note('');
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
  language.reset();
  everywhere.reset();
  muteOption.reset();
  musicOption.reset();
  speed.reset(); // like Remove sound, so no later download changes speed unseen
  crop.reset();
  burnLook.reset(null);
  playlist.hide();
  channelImages.show(null);
  setControls();
}

// Settings > Download as soon as a link is pasted: not for a link the app itself puts in the form to choose again.
let waits = false; // that link, or true for whatever comes next
const started = $('started');
const andBack = () => window.dispatchEvent(new Event('auto-started')); // Android: back to the app the link was shared from (mobile/web/links.js)

async function load(d) {
  const id = ++fetchId; // results from an older link are dropped
  if (!changing) pending = null; // those options were for another link
  const mayStart = prefs.autoStart && !(waits === true || (waits && waits === d?.url)); // not loaded again when it is there already: the next one starts
  waits = false;
  started.hidden = true;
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
  // Many links or files: a list made here, whose rows are read while it shows.
  if (d.files || d.links) {
    extraLinks.setBase(false);
    info = own = d.files ? ownList.filesInfo(d.files) : ownList.linksInfo(d.links, urlInput.siteOf);
    present();
    applyPending();
    ownList.fill(info, { alive: () => id === fetchId, onRow: (r, i) => {
      preview.setThumb(r.thumbnail);
      if (r.id) linkIds.set(i, r.id), markLinks([i]);
    } });
    return;
  }
  preview.showSkeleton();
  setButton('loading');
  const r = await api.fetchInfo(d.url);
  if (id !== fetchId) return;
  // Several links pasted together, and this one cannot be joined: the next one takes its place.
  const next = !(r.ok && extraLinks.isSingle(r.info)) && extraLinks.next(d.url, r);
  if (next) return forPending(() => urlInput.load(next));
  if (!r.ok) {
    pending = null;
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
  applyPending();
  // Not one of several links, a list, a file or a live stream: those wait to be chosen.
  if (!mayStart || !/^(video|slideshow|sound)$/.test(info.kind) || info.live || extraLinks.expects() || !$('pasted').hidden || !/^(slideshow|mp[34])$/.test(kind()) ) return;
  const key = formKey();
  await start();
  started.hidden = id !== fetchId || !(runner.current()?.key === key || queue.has(key));
  if (!started.hidden) andBack();
}

// A waiting download that is changed (Up next): its options, once its link is in the form again. Another link drops them.
let pending = null;
let changing = false; // the link that loads now is its own
function forPending(loadIt) {
  changing = true;
  loadIt();
  changing = false;
}
function applyPending() {
  if (!pending || (pending.bars && (extraLinks.loading() || extraLinks.expects()))) return;
  const f = pending;
  pending = null;
  formState.restore(f.fields);
  if (f.order) playlist.setOrder(f.order);
  if (f.rows) playlist.pickNumbers(f.rows, f.ids);
  if (f.slides) slidePicker.pickNumbers(f.slides);
  refresh();
}
function editWaiting({ form }) {
  pending = form;
  waits = true;
  forPending(() => {
    if (form.files || form.links) urlInput.loadMany(form);
    else if (form.file) urlInput.loadFile(form.file);
    else if (form.bars) {
      urlInput.load(form.bars.join('\n'), true);
      if (!prefs.multiLinks) loadAll(form.bars);
      $('pasted').hidden = true;
    } else urlInput.load(form.url, true);
  });
  $('url-section').scrollIntoView({ block: 'nearest' });
}

// A pasted list's links are known as videos once they were read: those downloaded before are marked then.
const linkIds = new Map(); // row -> the video's id
async function markLinks(rows = [...linkIds.keys()]) {
  const list = info;
  const done = new Set((await savedBefore(rows.map((i) => linkIds.get(i)))).map((d) => d.videoId));
  if (list === info) for (const i of rows) playlist.markRow(i, done.has(linkIds.get(i)));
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
    applyPending();
    return refresh();
  }
  started.hidden = true;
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
  applyPending(); // once the last link is there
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
  if (format.setAudioOnly(!!info.audioOnly, isFile() ? 'file' : isFiles() ? 'files' : 'link', !!info.noPicture)) subs.setFormat(format.get()); // an audio-only link (a podcast) or sound file: MP3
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
    subs.reset(isFiles() ? undefined : 'playlist');
    quality.setAll(info.qualitySet || (info.platform === 'tiktok' ? 'tiktokList' : info.platform)); // TikTok's HD and Normal, else resolutions
    if (isFiles()) speed.reset(), everywhere.reset(false, true);
    linkIds.clear();
    playlist.show(info);
    if (info.own) playlist.pickAll();
    channelImages.show(info); // channels and profiles only
  } else if (ownOptions()) {
    fileName.reset(fileTitle(info));
    mp3Details.show(info.tags, info.kind === 'sound');
    if (isSlideshow()) quality.setAll(info.platform === 'tiktok' ? 'tiktokSlides' : 'slides'); // HD or Normal for its images and video (TikTok: also Sharpened)
  } else {
    fileName.reset(fileTitle(info));
    clip.reset(info.duration, info);
    chapterFiles.reset(info);
    clip.setOff(false);
    mp3Details.show(info.tags, info.audioOnly); // none for a file on this device, which has its own
    subs.reset(info.subtitles);
    language.reset(info.languages);
    if (isFile()) everywhere.reset(!!info.plain);
    crop.reset(info);
    quality.set(info.platform, info.qualities);
    versionPicker.show(info.versions, quality.get()); // TikTok only
  }
  // What there is to save by itself as subtitles: a video's own, or a list's in common languages.
  const noSubs = isFile() || isFiles() || ownOptions() || info.audioOnly;
  if (!was) subFiles.reset(noSubs ? [] : isPlaylist() ? 'playlist' : info.subtitles, isPlaylist() ? '' : info.url || link.url);
  if (format.setSubtitles(!noSubs && (isPlaylist() || info.subtitles?.length > 0))) subs.setFormat(format.get());
  if (!was) burnLook.reset(info);
  if (was && photoList(was) === photoList()) showOptions();
  else setControls();
  if (!was) moreOptions.apply(); // those of the last video
  quality.updateSizes(), versionPicker.updateSizes(); // subtitles in a language this one lacks were left out again
  setEmpty(false);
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
  download: (s) => api.download(s.url, s.opts, s.dir),
  batch: (s) => api.downloadBatch(s.items, s.opts, s.dir),
  resume: (s) => api.resume(s.id),
  redownload: (s) => api.redownload(s.id, s.dir),
};
// Its folder is the one chosen now, also when it has to wait and another one is chosen for the next.
const runJob = (save) => {
  save.dir ??= folder.current();
  return () => CALLS[save.call](save);
};
const job = (save, extra) => ({ key: formKey(), title: info.title, thumb: info.avatar || info.thumbnail || '', detail: [buttonLabel.textContent.replace(/^(Download|Queue|Save) /, ''), buttonDetail.textContent].filter(Boolean).join(' · '), site: $('badge').textContent, run: runJob(save), save, form: formOf(), ...extra });
// What brings the form back to this download, to change it while it waits (editWaiting).
const formOf = () => ({
  url: link.url,
  ...(link.files && { files: link.files }),
  ...(link.links && { links: link.links }),
  ...(info.links && { bars: info.entries.map((v) => v.url) }),
  ...(isFile() && { file: { url: link.url, name: $('url').value } }),
  fields: formState.snapshot(),
  ...(isPlaylist() && !info.links && { rows: playlist.selected().map((v) => v.row + 1), ids: playlist.selected().map((v) => v.id), order: playlist.sorted() }),
  ...(isSlideshow() && slidePicker.picked() && { slides: slidePicker.picked().map((i) => i + 1) }),
});

// An MP3's title, creator and cover for a download's opts.
const tags = () => ({ tags: mp3Details.get() });

// Remove music for a download's opts, with the model's memory setting (Settings > Music remover).
const music = () => ({ music: musicOption.get(), musicReset: prefs.musicReset });

// Audio > Subtitles or Plain text.
const subOpts = () => ({ format: 'subs', languages: subFiles.picked(), as: subFiles.as() });

async function startBatch() {
  if (!listItems().length) return;
  if (subsOnly() && !subFiles.check()) return;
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
  const opts = subsOnly()
    ? { name: '', names, ...subOpts() }
    : isFiles()
    ? { quality: image ? thumbQuality.get() : q, name: '', format: picture() ? 'image' : f, imageFormat: imageFormat.get(), clip: null, speed: speed.get(), mute: muteOption.get(), everywhere: everywhere.get(), loud: volume.get(), ...music() }
    : image
    ? { name: '', names, format: 'image', imageFormat: imageFormat.get(), quality: thumbQuality.get() }
    : { loud: volume.get(), quality: sharpen ? 'hd' : q, version: sharpen, name: '', names, format: f, clip: null, subs: subs.read(), speed: speed.get(), mute: muteOption.get(), ...music(), ...tags(), imageFormat: imageFormat.get(), ...slides };
  const { links, mixed } = info;
  // Links of different sites: TikTok videos and photo posts have HD and Normal in place of a resolution.
  const items = listItems().map(({ hd, ...v }) => (mixed && (hd || (info.own && ownList.isTiktok(v.url))) && !image && !sharpen ? { ...v, opts: { quality: hdFor(q) } } : v));
  const asked = job({ call: 'batch', items, opts }, { batch: { links, noun: info.noun || (info.audioOnly ? 'track' : 'video'), ids: items.map((v) => v.id), rows: items.map((v) => v.row) } }); // before the question, as in start()
  if (links) {
    const format = kind();
    const pick = (v) => (format === 'mp3' ? '' : opts.version || v.opts?.quality || opts.quality);
    const dups = (await Promise.all(items.map((v) => savedBefore([v.id], pick(v))))).flatMap((d) => d.slice(0, 1));
    if (dups.length && !(await confirmDuplicate(dups[0], dups.length === 1 ? 'one of these links' : `${dups.length} of these links`))) return;
  }
  runner.submit(asked);
}

// Playlist progress events carry { batch: { index, total, status } }: "3 of 12: Downloading video".
function onProgress(p) {
  if (p.recording) return recorder.progress(p);
  if (p.batch) playlist.setStatus(p.batch, p.percent);
  if (p.paused) return progress.showPaused(api.resumeBatch, api.cancel);
  const list = p.batch?.total > 1 && (prefs.listProgress || p.batch.atOnce > 1) ? { ...p.batch, noun: runner.current()?.batch?.noun || 'video' } : null;
  if (p.stage) progress.update({ ...p, list, stage: p.batch ? `${p.batch.index + 1} of ${p.batch.total}: ${p.stage}` : p.stage });
}

// Those of a list's videos and posts that were downloaded before in the current format: a photo post as images, with Images
// chosen for them. pick: as for api.downloaded.
async function savedBefore(ids, pick) {
  await null; // a list that was just loaded: once its choices are set (present)
  const formats = [kind(), ...(photoList() && kind() === 'mp4' && slideshow.get() === 'images' ? ['post'] : [])];
  return (await Promise.all(formats.map((f) => api.downloaded(ids, f, pick, { speed: speed.get(), mute: muteOption.get(), ...music() })))).flat();
}

// Marks playlist rows downloaded before in the current format (unselecting them when first listed).
async function markPlaylist(ids, unselect) {
  if (info.own) return; // its rows are not known by a video's id (markLinks)
  playlist.markDownloaded((await savedBefore(ids)).map((d) => d.videoId), unselect, ids);
}

// The same rows once more: what counts as downloaded before depends on the format, the speed and the sound.
function markAgain() {
  if (isPlaylist()) markPlaylist(playlist.ids(), false);
  if (info?.own === 'links') markLinks();
}

async function start() {
  if (!info || button.disabled || runner.current()?.key === formKey()) return; // this exact download already runs or waits
  if (isPlaylist()) return startBatch();
  if (recorder.has(formKey())) return;
  if (subsOnly()) return subFiles.check() && runner.submit(job({ call: 'download', url: link.url, opts: { name: fileName.get(), names: prefs.nameStyle, ...subOpts() }, info: { id: info.id, title: info.title } }));
  if (recordable()) return recorder.start(job({ call: 'download', url: link.url, opts: { name: fileName.get(), names: prefs.nameStyle, format: format.get(), quality: quality.get() }, info: { id: info.id, title: info.title } }));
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
    ? { slideshow: mode, seconds: slideshow.getSeconds(), times: t.times, mute: muteOption.get(), name: fileName.get(), names, format: kind(), quality: quality.get(), imageFormat: imageFormat.get(), pick: mode === 'mp3' ? null : slidePicker.picked(), loud: volume.get(), ...tags() }
    : isSound()
    ? { name: fileName.get(), format: 'mp3', loud: volume.get(), ...tags() }
    : isFile()
    ? { quality: image ? thumbQuality.get() : quality.get(), name: fileName.get(), format: kind(), imageFormat: imageFormat.get(), clip: c.clip, fade: clip.fades(), look: crop.get(), gif: clip.gif(), speed: speed.get(), mute: muteOption.get(), everywhere: everywhere.get(), loud: volume.get(), ...music() }
    : image
      ? { name: fileName.get(), names, format: 'image', imageFormat: imageFormat.get(), quality: thumbQuality.get() }
      : { quality: quality.get(), version: versionPicker.get(), name: fileName.get(), names, format: format.get(), clip: c.clip, fade: clip.fades(), look: crop.get(), gif: clip.gif(), lang: language.get(), loud: volume.get(), chapters: chapterFiles.count() > 0, subs: subs.read(), speed: speed.get(), mute: muteOption.get(), ...music(), ...tags() };
  const url = link.url;
  const what = isSound() ? 'this sound' : isSlideshow() ? 'this post' : { mp3: 'this as MP3', image: 'this thumbnail' }[kind()] || 'this video';
  const asked = job({ call: 'download', url, opts, info: { id: info.id, title: info.title } }); // before the question: a link shared to the app meanwhile loads behind it
  const [dup] = isFile() || opts.chapters || opts.gif || opts.clip ? [] : await api.downloaded([info.id], kind(), pick, opts);
  if (dup && !(await confirmDuplicate(dup, what))) return;
  runner.submit(asked);
}

// History rows: an unfinished download (Resume), a finished one again (Re-download), or removing an
// unfinished one (the running download's progress stays).
const historyJob = (item, detail, call, save = { call, id: item.id }) => ({ key: `${detail}:${item.id}`, title: item.title || item.name, thumb: thumbSrc(item), detail, site: item.platform, run: runJob(save), save });
// A live stream's recording goes to the panel of those (recorder.js), also when the stream has ended meanwhile.
const submitEntry = (item, job) => (item.opts?.live ? recorder.start(job) : runner.submit(job));
const resumeEntry = (item) => submitEntry(item, { ...historyJob(item, 'Resume', 'resume'), once: true });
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
  mp3Details.setUp(prefs);
  playlist.setTickAll(prefs.tickNew);
  showOptions(); // Crop or turn
  if (info) quality.updateSizes(), versionPicker.updateSizes();
  refresh();
  if (document.documentElement.dataset.wide) document.documentElement.dataset.wide = prefs.wideLayout ? 'on' : 'off'; // desktop only (the preload sets it)
});
mp3Details.setUp(prefs);
playlist.setTickAll(prefs.tickNew);
engineSettings.init(prefs); // not awaited: reading the version takes a moment
cookieSettings.init();
// Slideshow mode, picked slides, quality and JPG/PNG all change the hint, file extension and button.
const slideChanged = () => {
  showOptions(); // also redoes the slideshow hint
  refresh();
};
slideshow.init(prefs, () => {
  slideChanged();
  if (photoList()) info.own ? markLinks() : markPlaylist(playlist.ids(), false); // as images or as videos
}, () => ({ count: slidePicker.picked()?.length ?? null, picked: slidePicker.picked(), quality: quality.get(), image: imageFormat.get(), mute: muteOption.get() }));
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
  // A banner that is a video: that video, as any other.
  const video = which === 'banner' && !info.images.banner && info.images.bannerVideo;
  if (video) {
    const id = new URL(video).searchParams.get('v');
    const title = `${info.title} banner`;
    const save = { call: 'download', url: video, opts: { format: 'mp4', quality: 'best', clip: null, name: title }, info: { id, title } };
    return runner.submit({ key: `${url} banner`, title, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, detail: 'MP4 banner', run: runJob(save), save });
  }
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
volume.init(prefs);
subFiles.init(() => {
  showOptions(); // also the file's ending
  refresh();
});
// Audio > Subtitles: the way to the ones in the video, under More options.
$('subs-to-video').addEventListener('click', () => {
  const [track] = subFiles.picked();
  $('format-options').querySelector('input[value="mp4"]').click();
  openedOptions ||= !$('more-options').open;
  $('more-options').open = true;
  subs.putInVideo(track);
  $('subs-on').focus({ preventScroll: true });
  $('subs-section').scrollIntoView({ block: 'start' });
});
hotkeySettings.init(prefs);
const settings = await api.getSettings();
folder.init(settings.saveDir);
// "Re-download as…": its link in the form (the next free link bar, with several), to choose again.
const chooseAgain = (item) => {
  waits = urlInput.detect(item.url)?.url || true;
  urlInput.receive(item.url);
  $('url-section').scrollIntoView({ block: 'nearest' });
};
// "Trim or edit…": a saved file in the form, as picked with Files, with More options open (clip, speed...) until another link is loaded.
let openedOptions = false;
const LOST = 'This file could not be opened. It may have been moved or renamed.';
// Saved files as links the app may read: { url, name } each, or null when one is gone. (Android copies them first.)
async function openSaved(items) {
  if (document.documentElement.dataset.platform === 'android') showToast(items.length > 1 ? 'Opening the files…' : 'Opening the file…');
  const files = [];
  for (const item of items) files.push(await api.editFile(item.file).catch(() => null));
  if (files.every(Boolean)) return files;
  showToast(items.length > 1 ? 'One of these files could not be opened. It may have been moved or renamed.' : LOST);
  return null;
}
async function editFiles(items) {
  const files = await openSaved(items);
  if (!files) return;
  urlInput.loadMany({ files });
  openedOptions = !$('more-options').open;
  $('more-options').open = true;
  $('url-section').scrollIntoView({ block: 'nearest' });
}
const stem = (name) => name.replace(/\.[^.]+$/, '');
// A download made of saved files, without the form: a clip or picture from the player, several joined.
const fileJob = (item, title, detail, file, opts) => {
  const save = { call: 'download', url: file.url, opts, info: { id: file.url, title } };
  return { key: JSON.stringify([file.url, opts]), title, thumb: thumbSrc(item), detail, site: item.platform, run: runJob(save), save };
};
async function saveClip(item, range) {
  const [file] = (await openSaved([item])) || [];
  if (!file) return;
  const times = [range.start, range.end].map((s) => formatDuration(s).replace(/:/g, '.')).join('-');
  const name = `${stem(item.name)} clip ${times}`;
  runner.submit(fileJob(item, name, `Clip, ${formatDuration(range.end - range.start)}`, file, { format: item.format === 'mp3' ? 'mp3' : 'mp4', quality: 'original', clip: range, name }));
}
async function savePicture(item, seconds) {
  const [file] = (await openSaved([item])) || [];
  if (!file) return;
  const name = `${stem(item.name)} at ${formatDuration(seconds).replace(/:/g, '.')}`;
  runner.submit(fileJob(item, name, 'Picture', file, { format: 'image', quality: 'normal', imageFormat: imageFormat.get(), at: Math.max(0, seconds - 0.002), name }));
}
async function joinFiles(items, name) {
  const files = await openSaved(items);
  if (files) runner.submit(fileJob(items[0], name || stem(items[0].name), `${items.length} videos joined`, files[0], { format: 'mp4', quality: 'original', join: files.map((f) => f.url), name }));
}
async function convertFiles(items) {
  const files = await openSaved(items);
  if (!files) return;
  const list = files.map((f, i) => ({ id: f.url, url: f.url, title: stem(items[i].name) }));
  const save = { call: 'batch', items: list, opts: { format: 'mp3', quality: 'original', name: '', loud: prefs.sameVolume } };
  runner.submit({ key: JSON.stringify(['mp3', list.map((v) => v.url)]), title: `${list.length} files as MP3`, thumb: thumbSrc(items[0]), detail: 'MP3', site: '', batch: { ids: [], noun: 'file' }, run: runJob(save), save });
}
history.init({ view: prefs.historyView, prefs, onEdit: (item) => editFiles([item]), onEditMany: editFiles, onConvert: convertFiles, onJoin: joinFiles, onClip: saveClip, onPicture: savePicture, onRenamed: progress.renamed, onChanged: tellSaved, onResume: resumeEntry, onDiscard: removeEntry, onChoose: chooseAgain, onRedownload: (item) => submitEntry(item, historyJob(item, /^file:/i.test(item.url || '') ? 'Save again' : 'Download again', 'redownload')) });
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
    queue.setListRuns(!!j.batch || recorder.busy());
  },
  onSettled: () => {
    setButton(info ? 'ready' : link ? 'loading' : 'idle');
    updatePrompt.check(); // it waits for the downloads to end
    engineSettings.setBusy(busy()); // no engine update while it is in use
  },
  onEditWaiting: editWaiting,
  // Nothing runs or waits any more: "When everything is finished" (desktop).
  onIdle: async (canceled) => {
    if (recorder.busy()) return; // a recording still runs: it ends all this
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
// Live streams are recorded next to the downloads.
const busy = () => runner.busy() || recorder.busy();
recorder.init({
  onHistory: history.render,
  onChange: () => {
    setButton(info ? 'ready' : link ? 'loading' : 'idle');
    engineSettings.setBusy(busy());
    queue.setListRuns(!!runner.current()?.batch || recorder.busy());
  },
  onEnd: runner.recordingEnded,
  again: (j) => recorder.start(j),
});
queue.restore(await api.savedUpNext().catch(() => []), runJob); // Up next of the last session
// "Watch it before you download" (desktop): the loaded video in the player, where Start here and End here set the clip.
const watchIt = () => player.watch({
  title: info.title, url: link.url, lang: language.get(), two: info.watch === 'two' || !!language.get(), kind: info.kind, media: info.media,
  onClip: (start, end) => {
    if (!/^mp[34]$/.test(format.get())) $('format-options').querySelector(`input[value="${info.audioOnly ? 'mp3' : 'mp4'}"]`).click(); // Thumbnail and Subtitles have no clip
    if (chapterFiles.count()) $('chapters-on').click();
    clip.set(start, end);
    openedOptions ||= !$('more-options').open;
    $('more-options').open = true;
    $('clip-section').scrollIntoView({ block: 'nearest' });
    progress.dismissFinal();
  },
});
preview.init({ onWatch: watchIt });
moreOptions.init(prefs);
$('more-options').addEventListener('change', markAgain);
subLook.init(prefs.subLook);
crop.init(() => {
  progress.dismissFinal();
  if (info) quality.updateSizes(), versionPicker.updateSizes();
  refresh();
});
subLook.onLook(refresh);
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
// The clip as a GIF hides what does not apply to one.
$('clip-kind').addEventListener('change', showOptions);
$('clip-on').addEventListener('change', showOptions);
for (const id of ['more-options', 'filename-section', 'mp3-details']) {
  $(id).addEventListener('change', refresh);
  $(id).addEventListener('input', refresh);
}
speed.init(subs.setSpeed);
// A clip from later in the video gets subtitles only in its picture (the others have the whole video's times).
// So do a video's chapters as files, and those leave no clip.
const clipSubs = () => subs.setClip(chapterFiles.count() ? 'chapters' : clip.gif() ? 'gif' : clip.count() ? 'parts' : $('clip-on').checked && clip.range().start !== 0);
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
  else if (command === 'cancel') progress.pressCancel();
  else if (command === 'hotkey-taken') hotkeySettings.taken();
  else if (command === 'files') api.getSettings().then((s) => history.render(s.history));
  else takeLater(text);
});
// A link from outside waits until an open window (the player, a question) is closed; the last one counts.
let later = null;
function takeLater(text) {
  const open = document.querySelector('dialog[open]');
  if (!open) return urlInput.receive(text);
  if (later === null) open.addEventListener('close', () => setTimeout(() => {
    const link = later;
    later = null;
    takeLater(link);
  }), { once: true });
  later = text;
}
button.addEventListener('click', start);
for (const id of ['filename', 'mp3-title', 'mp3-artist']) $(id).addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && start()); // not the Enter that picks a Japanese or Chinese word
startupCheck.done();
api.selfCheck().then(startupCheck.show);
updatePrompt.init(busy);
backupSettings.init(busy);
