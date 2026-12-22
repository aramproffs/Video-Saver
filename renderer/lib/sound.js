// Completion and error sounds, as chosen in Settings > Notifications. Files come from assets/sounds/
// (notification.* is the default, error.* the default for failures) or a custom file the host stored.
// Desktop plays them here; Android plays them natively on the notification stream (api.playSound).
const ORDER = ['mp3', 'wav', 'ogg', 'm4a'];
let files = [];

// Reads the list of files in assets/sounds/ once at start.
export async function load() {
  files = await window.api.soundFiles().catch(() => []);
  return files;
}

const named = (base) => ORDER.map((ext) => `${base}.${ext}`).find((f) => files.includes(f));
export const defaultFile = (kind) => (kind === 'error' ? named('error') || named('notification') : named('notification'));
// Files other than the two defaults, offered by name in the dropdowns.
export const extraFiles = () => files.filter((f) => !/^(notification|error)\.[^.]+$/.test(f));

// { asset } or { custom } file to play for 'done' / 'error', or null (None, Android's own sound, missing file).
export function source(kind, prefs) {
  const choice = prefs[`${kind}Sound`];
  if (choice === 'custom') return prefs[`${kind}Custom`] ? { custom: prefs[`${kind}Custom`] } : null;
  const name = choice?.startsWith('file:') ? choice.slice(5) : choice === 'default' ? defaultFile(kind) : null;
  return name && files.includes(name) ? { asset: name } : null;
}

let audio = null;
// `test`: the Play button in Settings. Android's channel sound ('system') otherwise comes with the notification, unless
// "Show a notification" is off.
export function play(kind, prefs, test = false) {
  const volume = prefs.soundVolume / 100;
  if (prefs[`${kind}Sound`] === 'system') return (test || !prefs.notifications) && window.api.playChannelSound?.(volume);
  const src = source(kind, prefs);
  if (!src) return;
  if (window.api.playSound) return window.api.playSound(src, volume);
  audio?.pause();
  audio = new Audio(src.custom ? `vs-sound://custom/${encodeURIComponent(src.custom)}` : `vs-sound://assets/${encodeURIComponent(src.asset)}`);
  audio.volume = volume;
  audio.play().catch(() => {});
}
