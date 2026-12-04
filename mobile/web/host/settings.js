// Android version of main/settings.js: the same get/save, kept in the WebView's localStorage.
// saveDir is the app's work folder (yt-dlp writes there); finished files then move to Downloads.
const KEY = 'video-saver-settings';
let data;
let broken = false; // saved settings existed but could not be read (selfCheck in android-api.js reports it)

// Missing fields read as defaults. Unreadable settings are kept under "<KEY>.bak" and the app starts fresh.
export function get() {
  if (!data) {
    const raw = localStorage.getItem(KEY);
    let saved = {};
    try {
      saved = JSON.parse(raw) || {};
      if (typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Not a settings object');
    } catch {
      saved = {};
      broken = true;
      try {
        localStorage.setItem(`${KEY}.bak`, raw);
      } catch {}
    }
    data = { saveDir: '', theme: 'system', history: [], ...saved };
    if (!Array.isArray(data.history)) data.history = [];
  }
  return data;
}

export const unreadable = () => (get(), broken);

export function save(patch) {
  Object.assign(get(), patch);
  localStorage.setItem(KEY, JSON.stringify(data));
  return data;
}
