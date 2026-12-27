import { $ } from '../lib/dom.js';
import { subBox, lookControls } from '../lib/sub-look.js';
import { videoPicture } from '../lib/video-picture.js';
import * as subs from './subtitle-options.js';
import * as crop from './crop-option.js';
import * as clip from './clip-inputs.js';

// More options > Download subtitles > In the picture: how they will look, on one of the video's own pictures with something
// that is said there (lib/sub-look.js: moved, widened and styled there). Its words come from the video's subtitles; a
// sample stands in until they are read, and for lists.
const root = $('burn');
const stage = $('burn-stage');
const SAMPLE = 'This is how the subtitles will look in your video.';
let info = null;
let shown = ''; // what the stage shows
const picture = videoPicture(stage, () => words.draw());
const words = subBox(stage, () => {
  const c = picture.canvas;
  return c.hidden ? null : { left: c.offsetLeft, top: c.offsetTop, width: c.offsetWidth, height: c.offsetHeight };
});
$('burn-controls').append(lookControls());

export function reset(loaded) {
  info = loaded;
  shown = '';
  picture.clear();
  words.say('');
  draw();
}

// A line of a usual length near the middle of what is saved.
function lineOf(cues) {
  const { start, end } = $('clip-on').checked ? clip.range() : {};
  const inside = cues.filter((c) => c.start >= (start || 0) && (end == null || c.end <= end));
  const good = (inside.length ? inside : cues).filter((c) => c.text.length > 20 && c.text.length < 90);
  const from = good.length ? good : cues;
  return from[Math.floor(from.length / 2)];
}

async function draw() {
  const now = subs.read();
  const on = now?.mode === 'burn' && !!info;
  root.hidden = !on;
  if (!on) return;
  picture.setLook(crop.get());
  const single = info.kind === 'video';
  const key = single ? `${info.url} ${now.code} ${now.auto}` : 'list';
  if (key === shown) return words.draw();
  shown = key;
  words.say(SAMPLE);
  picture.show(info, (info.duration || 0) / 2);
  if (!single) return;
  const r = await window.api.words(info.url, now).catch(() => null);
  if (shown !== key || !r?.ok || !r.cues.length) return;
  const line = lineOf(r.cues);
  words.say(line.text);
  if (info.watch) picture.show(info, (line.start + line.end) / 2);
}
subs.init(draw);
crop.onLook(draw);
