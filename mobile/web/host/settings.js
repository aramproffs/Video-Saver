// Android version of main/settings.js: the same get/save, kept in the WebView's localStorage.
// saveDir is the app's work folder (yt-dlp writes there); finished files then move to Downloads.
const KEY = 'video-saver-settings';
let data;

export function get() {
  if (!data) {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {}
    data = { saveDir: '', theme: 'light', history: [], ...saved };
  }
  return data;
}

export function save(patch) {
  Object.assign(get(), patch);
  localStorage.setItem(KEY, JSON.stringify(data));
  return data;
}
