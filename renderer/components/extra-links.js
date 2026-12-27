import { $, h, icons, reveal } from '../lib/dom.js';
import { detect, firstLink, allLinks, clipboardText, INVALID } from './url-input.js';
import { lengthOf } from './preview.js';
import { showToast } from './toast.js';
import { cookieButton } from './add-cookies.js';

// Settings > Accessibility > Several links at once: link bars 2 to 10 under the first link and its preview
// (url-input.js, preview.js). An empty one follows each filled bar; each shows its own preview. app.js saves all the
// links together with the same options. Only single videos and photo posts: a list, sound or file is loaded alone.
const MAX = 9; // and the first one: 10
const root = $('extra-links');
const touch = document.documentElement.dataset.platform === 'android';
let on = false; // the setting
let once = false; // on for the links pasted together only ("Load all 4" with the setting off), until they are cleared
let base = false; // the first bar holds a link others can join
let bars = []; // { el, input, badge, msg, clear, card, parts, timer, asked: its link, token: the fetch running, info, taken: its video is in another bar, slot }
let slots = 0; // each bar fetches on its own (the first one is slot 0), so one does not stop another's
let waiting = []; // links pasted into the first bar with its own: they fill the next bars once that one has loaded
let tries = 0; // how many of them may still take the first one's place when it cannot be joined (next())
let app = {}; // { onChange(), onSubmit(), isTaken(url, info), onUpdate(again): its button's action, or false } from app.js

export const isSingle = (info) => info?.kind === 'video' || info?.kind === 'slideshow';
const active = () => (on || once) && base;
export const infos = () => (active() ? bars.flatMap((b) => b.info || []) : []);
export const loading = () => active() && bars.some((b) => b.token);
export const expects = () => waiting.length > 0; // more links of the same paste are still to come

export function init(handlers) {
  app = handlers;
}

export function setEnabled(value) {
  if (on === value) return;
  on = value;
  once = false;
  if (value) sync();
  else reset();
  app.onChange();
}

export function setBase(value) {
  base = value;
  if (once && !value && !waiting.length && !bars.some((b) => b.info || b.token)) return reset(); // all cleared: one bar again
  sync();
  pour();
  if (value) askAgain();
}

// Bars whose video was in another bar: once more, since that one was cleared or holds another link now.
const askAgain = () => bars.filter((b) => b.taken).forEach((b) => load(b, b.asked));

// The same video, also through another kind of link (youtube.com/shorts/... and watch?v=...).
export const sameVideo = (a, b) => a.url === b.url || (a.platform === b.platform && a.platform !== 'other' && !!a.id && a.id === b.id);

// Drops every extra link (a new start, or the setting turned off).
export function reset() {
  for (const b of bars) drop(b);
  bars = [];
  waiting = [];
  once = false;
  root.replaceChildren();
  sync();
}

// Several links pasted into the first bar: gives its own (the first), the others wait for it; '' for a single link.
export function split(text) {
  const links = on || once ? allLinks(text) : [];
  if (links.length < 2) return '';
  waiting = links.slice(1);
  tries = waiting.length;
  return links[0];
}

// "Load all 4" (url-input.js): the others wait for the first one like those above.
export function loadAll(links) {
  once = !on;
  waiting = links.slice(1);
  tries = waiting.length;
  sync();
  pour();
}

// The waiting links go into the next bars.
export function pour() {
  if (!active() || !waiting.length) return;
  const links = waiting;
  waiting = [];
  addAll(links);
}

// The first link failed, or is a list or sound (r.ok): the next waiting one takes its place, and it goes to the end, to
// say why in a bar of its own. '' when each has been tried, none waits, or there is no connection to load any.
export function next(url, r) {
  if (!waiting.length) return '';
  if (!navigator.onLine || /^No network connection/.test(r.error)) return showToast('The other links load once this one does.'), '';
  if (tries > 0) {
    tries--;
    waiting.push(url);
    return waiting.shift();
  }
  const others = waiting.length === 1 ? 'The other link is' : `The other ${waiting.length} links are`;
  showToast(`${others} waiting. Clear this one to load the next${r.ok ? ': playlists, profiles and sounds are saved one at a time' : ''}.`);
  return '';
}

// The first extra link leaves its bar, to take the cleared first one's place; '' when there is none.
export function take() {
  if (!active()) return waiting.shift() || '';
  const bar = bars.find((b) => b.info);
  if (!bar) return '';
  const { url } = bar.info;
  remove(bar, false, true); // setBase() asks again, once the first bar holds this link
  return url;
}

// A link from outside the bars (shared, dropped, Ctrl+V): goes into the next free bar. False when the bars are not in
// use, so the first bar takes it.
export function add(text) {
  if (!active()) return false;
  const links = allLinks(text);
  if (links.length > 1) addAll(links);
  else if (free()) fill(free(), text);
  else showToast(`All ${MAX + 1} link bars are in use.`);
  return true;
}

const free = () => bars.find((b) => !b.info && !b.token && !b.input.value) || bars.find((b) => !b.info && !b.token);

// Each link into a free bar of its own, without those already in one.
function addAll(links) {
  const fresh = links.filter((url) => !app.isTaken(url) && !bars.some((b) => b.asked === url || b.info?.url === url));
  while (fresh.length && bars.some((b) => !b.input.value)) fill(bars.find((b) => !b.input.value), fresh.shift());
  if (fresh.length) showToast(`All ${MAX + 1} link bars are in use. ${fresh.length} link${fresh.length === 1 ? ' was' : 's were'} left out.`);
}

// An empty bar after the filled ones, while there is room.
function sync() {
  root.hidden = !active();
  if (!active()) return;
  if (bars.length < MAX && (!bars.length || bars.at(-1).asked)) {
    bars.push(make());
    root.append(bars.at(-1).el);
  }
  bars.forEach((b, i) => {
    b.name.textContent = `Link ${i + 2}`;
    b.clear.ariaLabel = `Clear link ${i + 2}`;
    b.paste.ariaLabel = `Paste link ${i + 2}`;
  });
}

function make() {
  const id = `url-extra-${++slots}`;
  const bar = { slot: slots, asked: '', info: null, token: null };
  bar.name = h('label', { className: 'label', htmlFor: id });
  bar.badge = h('span', { className: 'badge', hidden: true });
  bar.input = h('input', { className: 'input input-lg', id, type: 'text', inputMode: 'url', spellcheck: false, autocomplete: 'off', placeholder: 'Paste another link' });
  bar.input.setAttribute('autocapitalize', 'off');
  bar.input.setAttribute('aria-describedby', `${id}-msg`);
  bar.clear = h('button', { className: 'btn btn-ghost btn-icon input-clear', type: 'button', innerHTML: icons.x, hidden: true, onclick: () => remove(bar, true) });
  bar.paste = h('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Paste', onclick: () => paste(bar) });
  bar.msg = h('div', { className: 'field-msg', id: `${id}-msg`, role: 'alert' });
  bar.img = h('img', { alt: '' });
  bar.img.addEventListener('error', () => (bar.img.hidden = true));
  bar.title = h('p', { className: 'preview-title', dir: 'auto' });
  bar.channel = h('span');
  bar.length = h('span');
  bar.card = h('div', { className: 'preview', hidden: true }, h('div', { className: 'thumb' }, bar.img), h('div', { className: 'preview-text' }, bar.title, h('p', { className: 'preview-meta' }, bar.channel, bar.length)));
  bar.card.setAttribute('aria-live', 'polite');
  bar.el = h('section', { className: 'field' }, h('div', { className: 'label-row' }, bar.name, bar.badge), h('div', { className: 'url-row' }, h('div', { className: 'input-wrap' }, bar.input, bar.clear), bar.paste), bar.msg, bar.card);

  bar.input.addEventListener('input', () => (allLinks(bar.input.value).length > 1 ? fill(bar, bar.input.value) : check(bar))); // several: a phone keyboard's paste
  bar.input.addEventListener('paste', (e) => {
    e.preventDefault();
    fill(bar, e.clipboardData.getData('text'));
  });
  bar.input.addEventListener('blur', () => {
    if (!bars.includes(bar)) return; // just removed
    if (!bar.input.value.trim() && bar !== bars.at(-1)) remove(bar); // emptied by hand: no gap between the links
    else check(bar, { now: true, showError: true });
  });
  bar.input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bar.input.value && !touch) {
      e.preventDefault();
      remove(bar, true);
    } else if (e.key === 'Enter') {
      check(bar, { now: true, showError: true });
      app.onSubmit();
    }
  });
  return bar;
}

function setError(bar, text, retry, update) {
  bar.input.setAttribute('aria-invalid', String(!!text));
  bar.msg.replaceChildren();
  if (!text) return;
  bar.msg.append(h('span', { textContent: text }), ...cookieButton(text, retry));
  const button = update ? ['Update engine and retry', update] : retry && ['Try again', retry];
  if (button) bar.msg.append(h('button', { className: 'btn btn-ghost', type: 'button', textContent: button[0], onclick: button[1] }));
}

// Forgets the bar's link (its text stays); true when there was one.
function drop(bar) {
  const had = !!(bar.info || bar.token);
  clearTimeout(bar.timer);
  if (bar.token) {
    window.api.cancelInfo(bar.slot);
    bar.token.stop?.(); // its turn goes to the next bar at once
  }
  bar.asked = '';
  bar.taken = false;
  bar.info = bar.token = null;
  bar.card.hidden = true;
  setError(bar, '');
  return had;
}

function remove(bar, focus, quiet) {
  drop(bar);
  bars = bars.filter((b) => b !== bar);
  bar.el.remove();
  sync();
  if (focus) (bars.at(-1)?.input || $('url')).focus();
  app.onChange();
  if (!quiet) askAgain();
}

// As the first bar: a valid link loads after a short pause, errors wait for blur, paste or Enter.
function check(bar, { now = false, showError = false } = {}) {
  bar.clear.hidden = !bar.input.value;
  const d = detect(bar.input.value);
  bar.badge.hidden = !d?.platform;
  bar.badge.textContent = d?.name || '';
  if (d?.url && d.url === bar.asked) return; // loading, loaded or failed already
  const had = drop(bar);
  if (d?.error && showError) setError(bar, INVALID);
  if (d?.url && now) return load(bar, d.url);
  if (d?.url) bar.timer = setTimeout(() => load(bar, d.url), 400);
  if (had) app.onChange();
}

function fill(bar, text) {
  if (!bar.info && !bar.token) bar.asked = ''; // the link that failed there, pasted again, is tried again
  const [first, ...others] = allLinks(text);
  bar.input.value = (others.length ? first : firstLink(text) || text).trim();
  check(bar, { now: true, showError: true });
  if (touch) bar.input.blur();
  if (others.length) addAll(others);
}

async function paste(bar) {
  const text = await clipboardText();
  if (text.trim()) fill(bar, text);
  else bar.input.focus();
}

// A few links are read at a time: each runs an engine of its own, too much for a phone when ten are pasted at once.
const FETCHES = 3;
let fetching = 0;
const turns = [];
async function fetchInfo(bar, url, token) {
  while (fetching >= FETCHES) await new Promise((resolve) => turns.push(resolve));
  if (bar.token !== token) return turns.shift()?.(); // gone meanwhile: the next one's turn
  fetching++;
  try {
    return await Promise.race([window.api.fetchInfo(url, bar.slot), new Promise((resolve) => (token.stop = resolve))]);
  } finally {
    fetching--;
    turns.shift()?.();
  }
}

async function load(bar, url) {
  const token = {};
  clearTimeout(bar.timer);
  setError(bar, '');
  Object.assign(bar, { asked: url, token, info: null, taken: false });
  bar.title.textContent = 'Fetching video info';
  bar.channel.textContent = bar.length.textContent = '';
  bar.img.removeAttribute('src');
  bar.card.classList.add('is-loading');
  reveal(bar.card);
  sync();
  app.onChange();
  const r = await fetchInfo(bar, url, token);
  if (bar.token !== token) return; // another link, or the bar is gone
  bar.token = null;
  const info = r.info && { ...r.info, url: r.info.url || url };
  const taken = info && (app.isTaken(info.url, info) || bars.some((b) => b.info && sameVideo(b.info, info)));
  const again = () => bar.asked === url && load(bar, url); // not over a link typed there since
  if (!r.ok) setError(bar, r.error, again, r.update && app.onUpdate(again));
  else if (!isSingle(info)) setError(bar, 'Only single videos and photo posts can be added here. Use the first link bar for a playlist, profile or sound.');
  else if (taken) (bar.taken = true), setError(bar, 'This link is already in another bar.');
  else show(bar, info);
  bar.card.hidden = !bar.info;
  app.onChange();
}

function show(bar, info) {
  bar.info = info;
  bar.card.classList.remove('is-loading');
  bar.img.hidden = !info.thumbnail;
  if (info.thumbnail) bar.img.src = info.thumbnail;
  bar.title.textContent = info.title;
  bar.channel.textContent = info.channel;
  bar.length.textContent = lengthOf(info);
}
