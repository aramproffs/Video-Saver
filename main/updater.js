const { app } = require('electron');

// Installed builds check GitHub Releases (build.publish in package.json) at start and every 6 hours.
// A newer version downloads in the background (checked against its sha512 in latest.yml) and
// installs when the app quits; Windows shows a notification when it is ready. No token is needed:
// the releases are public.
function start() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('error', () => {}); // offline or no release yet: try again at the next check
  const check = () => autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}

module.exports = { start };
