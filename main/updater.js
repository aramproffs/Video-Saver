const { app, shell, Notification } = require('electron');
const appWindow = require('./app-window');

// Installed builds check GitHub Releases (build.publish in package.json) at start and every 6 hours.
// A newer version downloads in the background (checked against its sha512 in latest.yml) and
// installs when the app quits; Windows shows a notification when it is ready. No token is needed:
// the releases are public. Settings > About shows the state and can restart to install at once.
// macOS installs updates only for apps signed with an Apple Developer ID, which the Mac build is not
// (ad-hoc signed): there a newer version is announced (notification, Settings > About) and downloaded by hand.
const manual = process.platform === 'darwin';
const download = () => shell.openExternal('https://github.com/aramproffs/Video-Saver/releases/latest');
let state = { status: app.isPackaged ? 'idle' : 'dev' };
let updater = null;
let notice = null; // kept, so its click still arrives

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
  autoUpdater.on('checking-for-update', () => state.status !== 'ready' && set({ status: 'checking' }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('update-available', (info) => {
    if (!manual) return set({ status: 'downloading', version: info.version, percent: 0 });
    if (state.version !== info.version && Notification.isSupported()) {
      notice = new Notification({ title: `Media Saver ${info.version} is available`, body: 'Click to download it.' });
      notice.on('click', download);
      notice.show();
    }
    set({ status: 'available', version: info.version });
  });
  autoUpdater.on('download-progress', (p) => Math.round(p.percent) !== state.percent && set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version }));
  // Offline or no release yet: try again at the next check.
  autoUpdater.on('error', () => state.status !== 'ready' && set({ status: 'idle' }));
  const check = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}

// "Restart to update": quits and installs now ("Keep running in the tray" must not turn the close into a hide).
// A running download pauses and shows Resume after the restart, as on any quit. Mac ("Download"): the release page.
function install() {
  if (state.status === 'available') return download();
  if (state.status !== 'ready') return;
  appWindow.allowQuit();
  updater.quitAndInstall();
}

module.exports = { start, install, state: () => state };
