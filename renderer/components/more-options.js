import { $ } from '../lib/dom.js';
import { read, restore } from '../lib/form-state.js';
import * as subs from './subtitle-options.js';

// More options as a whole. The options that are set start each new link too, also one that starts by itself (pref
// keepOptions: { <field>: its value }). What belongs to one video is never kept: a clip and its parts, one of its versions,
// the seconds of its slides. Some have a pref of their own.
const wrap = $('more-wrap');
const NOT = /clip|parts|fade|slide-|loud|image-format|thumb-quality/;
let kept = {};
let applying = false; // the options are being put back, not chosen

export function setHidden(hidden) {
  wrap.hidden = hidden;
}

export function init(prefs) {
  kept = prefs.keepOptions || {};
  // After the others, so that what a choice changes elsewhere is in it.
  const changed = () => applying || setTimeout(note);
  for (const type of ['change', 'input']) $('more-options').addEventListener(type, changed);
  $('quality-options').addEventListener('change', changed); // a TikTok version follows it
  for (const id of ['crop-left', 'crop-right', 'crop-mirror', 'crop-stage']) for (const type of ['click', 'keyup']) $(id).addEventListener(type, changed);
}

// What is set now, of the fields that apply to what is loaded: the others keep what they had. A TikTok version only when
// every video has it (Sharpened), a spoken language only when it is not the video's own, and how subtitles are saved only
// when that was a choice (with a clip or another speed it is always in the picture).
function now() {
  const own = $('language').selectedIndex < 1;
  const forced = $('subs-mode').querySelector('input').disabled;
  return Object.fromEntries(read($('more-options')).filter(([key]) => !NOT.test(key) && (!key.includes('"version"') || key.includes('sharpen')) && !(own && key === '[id="language"]') && !(forced && key.startsWith('[name="subs-mode"]'))));
}
let saving;
function note() {
  if (wrap.hidden) return;
  const next = now();
  // Of several choices only the one that is made now; a version or language that is no longer chosen goes.
  const shown = (id) => !$(id).closest('[hidden]');
  const names = new Set(Object.keys(next).map((key) => /^\[name="[^"]+"\]/.exec(key)?.[0]).filter(Boolean));
  if (shown('version')) names.add('[name="version"]');
  if (shown('language')) names.add('[id="language"]');
  kept = { ...Object.fromEntries(Object.entries(kept).filter(([key]) => ![...names].some((n) => key.startsWith(n)))), ...next };
  clearTimeout(saving);
  saving = setTimeout(() => window.api.setPrefs({ keepOptions: kept }).catch(() => {}), 250);
}

// Puts them into the form of a link that has just loaded (app.js).
export function apply() {
  if (wrap.hidden) return;
  const mine = kept;
  applying = true;
  // In the page's order, each looked at when it is its turn: a box shows the fields that go with it.
  const nodes = Object.entries(mine).map(([key, value]) => [$('more-options').querySelector(key), key, value]).filter(([x]) => x);
  nodes.sort(([a], [b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  for (const [x, key, value] of nodes) if (!x.closest('[hidden]')) restore([[key, value]]);
  subs.keepLanguage(mine['[id="subs-lang"]']);
  applying = false;
}
