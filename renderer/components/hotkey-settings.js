import { $, h } from '../lib/dom.js';
import { showToast } from './toast.js';

// Settings > Miscellaneous > Shortcut that works anywhere (desktop, main/hotkey.js): the keys are pressed here to choose them.
// They hold Ctrl or Alt (or a key F1 to F24), so that no letter is taken from every other program.
const mac = /Mac/i.test(navigator.platform);
const keys = $('hotkey-keys');
const set = $('hotkey-set');
const off = $('hotkey-off');
const msg = $('hotkey-msg');
let value = '';
let listening = false;

const NAMES = { CommandOrControl: mac ? 'Cmd' : 'Ctrl', Control: 'Ctrl', Super: mac ? 'Cmd' : 'Win', Alt: mac ? 'Option' : 'Alt', PageUp: 'Page Up', PageDown: 'Page Down' };
const KEYS = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Space: 'Space' };

// What was pressed, as Electron names it ("CommandOrControl+Alt+V"), '' while only Ctrl, Alt or Shift are down.
// A letter or digit is the one on the key (keyCode), not the one an English keyboard has there: Y and Z change places on a German one.
function read(e) {
  const key = String.fromCharCode(e.keyCode).match(/^[A-Z0-9]$/)?.[0] || e.code.match(/^F\d{1,2}$/)?.[0] || KEYS[e.code];
  if (!key) return '';
  const main = mac ? e.metaKey : e.ctrlKey;
  return [main && 'CommandOrControl', mac && e.ctrlKey && 'Control', !mac && e.metaKey && 'Super', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}
// Keys other programs need all the time (copy, paste, close...), and typing itself.
const TAKEN = /^(CommandOrControl|Alt|Super)\+([A-Z0-9]|F4|Space|Left|Right|Up|Down|Home|End|Insert)$|^(Shift\+)?([A-Z0-9]|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert)$|^F(1|5|11)$/;

function draw() {
  keys.replaceChildren(...(listening ? ['Press the keys now, or Esc'] : value ? value.split('+').map((k) => h('kbd', { textContent: NAMES[k] || k })) : ['Not set']));
  set.textContent = listening ? 'Cancel' : value ? 'Change' : 'Set shortcut';
  off.hidden = !value || listening;
}

// At the start another program had the keys already.
export function taken() {
  msg.textContent = 'Another program uses these keys now, so they do not work here. Choose others.';
  showToast(`Another program uses ${value.split('+').map((k) => NAMES[k] || k).join('+')} now, so your shortcut does not work. Choose other keys in Settings.`, 'OK');
}

function listen(on) {
  if (listening === on) return;
  listening = on;
  window.api.holdHotkey(on); // the current keys can be pressed here meanwhile
  draw();
}

async function save(next) {
  listen(false);
  msg.textContent = '';
  const r = await window.api.setPrefs({ hotkey: next }).catch((e) => ({ ok: false, error: e.message }));
  if (r.ok) value = next;
  else msg.textContent = r.error || 'This setting could not be saved.';
  draw();
}

export function init(prefs) {
  value = prefs.hotkey;
  draw();
  // The other way in from outside (under General): a bookmark for the browser (main/browser-link.js).
  $('browser-copy').addEventListener('click', async () => {
    const ok = await window.api.copyBookmark?.().catch(() => false);
    $('browser-msg').textContent = ok ? 'Copied. Paste it as the address of a new bookmark.' : 'The button could not be copied. Try again.';
  });
  set.addEventListener('click', () => {
    msg.textContent = '';
    listen(!listening);
  });
  off.addEventListener('click', () => save('').then(() => set.focus()));
  // Before the app's own shortcuts, and before Settings closes on Esc.
  window.addEventListener('keydown', (e) => {
    if (!listening) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') return listen(false);
    const pressed = read(e);
    if (!pressed) return;
    if (TAKEN.test(pressed)) return void (msg.textContent = 'Other programs need these keys. Hold two keys with it, such as Ctrl and Alt.'.replace('Ctrl', NAMES.CommandOrControl).replace('Alt', NAMES.Alt));
    save(pressed);
  }, true);
  set.addEventListener('blur', () => listen(false));
  $('settings').addEventListener('toggle', (e) => e.newState === 'closed' && listen(false));
}
