const { app, shell } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');
const tray = require('./tray');

// Installed builds check GitHub Releases (build.publish in package.json) at start and every 6 hours.
// A newer version downloads in the background (checked against its sha512 in latest.yml) and installs
// only when asked, like Android: the pop-up at every launch (renderer/components/update-prompt.js) or
// Settings > About, which show the state and restart to install it. No token is needed: the releases
// are public.
// macOS installs updates only for apps signed with an Apple Developer ID, which the Mac build is not
// (ad-hoc signed): there a newer version is announced (the same pop-up, Settings > About) and downloaded by hand.
const manual = process.platform === 'darwin';
const download = () => shell.openExternal('https://github.com/aramproffs/Video-Saver/releases/latest');
// The release's text on GitHub (HTML), for the pop-up's "What's new".
const notesOf = (info) => (typeof info.releaseNotes === 'string' ? info.releaseNotes : '');
let state = { status: app.isPackaged ? 'idle' : 'dev' };
let updater = null;

function set(patch) {
  state = { ...state, ...patch };
  const win = appWindow.get();
  if (win && !win.isDestroyed()) win.webContents.send('update:state', state);
}

function start() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  updater = autoUpdater;
  autoUpdater.autoDownload = !manual;
  autoUpdater.autoInstallOnAppQuit = false; // like Android: after "Not now" nothing installs, the next launch asks again
  autoUpdater.on('checking-for-update', () => state.status !== 'ready' && set({ status: 'checking' }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('update-available', (info) => {
    if (!manual) return set({ status: 'downloading', version: info.version, percent: 0, notes: notesOf(info) });
    set({ status: 'available', version: info.version, notes: notesOf(info) });
  });
  autoUpdater.on('download-progress', (p) => Math.round(p.percent) !== state.percent && set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version }));
  // Offline or no release yet: try again at the next check.
  autoUpdater.on('error', () => state.status !== 'ready' && set({ status: 'idle' }));
  const check = () => autoUpdater.checkForUpdates().catch(() => {}); // no system notification: the pop-up asks
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}

// "Restart to update": quits and installs now ("Keep running in the tray" must not turn the close into a hide).
// A running download pauses and shows Resume after the restart, as on any quit; Up next is not kept, so it asks then. Mac ("Download"): the release page.
async function install() {
  if (state.status === 'available') return download();
  if (state.status !== 'ready') return;
  if (activity.waiting() && !(await tray.ask())) return;
  appWindow.allowQuit();
  updater.quitAndInstall();
}

module.exports = { start, install, state: () => state };
