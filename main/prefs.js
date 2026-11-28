const settings = require('./settings');

// App preferences shown in Settings. Each has a default and a validator; the theme lives apart in settings.js.
const DEFAULTS = { notifications: true, sound: false, minimizeToTray: false, saveHistory: true };

const bool = (v) => typeof v === 'boolean';
const VALID = { notifications: bool, sound: bool, minimizeToTray: bool, saveHistory: bool };

function get() {
  const saved = settings.get();
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, VALID[k](saved[k]) ? saved[k] : DEFAULTS[k]]));
}

function set(patch) {
  for (const [k, v] of Object.entries(patch)) if (!VALID[k]?.(v)) throw new Error(`Invalid setting: ${k}`);
  settings.save(patch);
  return get();
}

module.exports = { get, set };
