const path = require('path');
const { app, Tray, Menu, nativeImage, dialog } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');

let tray = null;

function tooltip(n) {
  tray.setToolTip(n ? `Media Saver: ${n} active download${n > 1 ? 's' : ''}` : 'Media Saver: no active downloads');
}

// Quitting mid-download asks first; the download then shows as Interrupted with Resume next time.
async function quit() {
  if (activity.count()) {
    const win = appWindow.get();
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'A download is in progress.',
      detail: 'Quit anyway? You can resume it the next time you open the app.',
    });
    if (response !== 0) return;
  }
  appWindow.allowQuit();
  app.quit();
}

// Tray (Windows, Linux) or menu bar (macOS) icon with Show app and Quit. Read from the bundled
// build/icon.png, not the exe: Windows serves exe icons from a cache that can stay stale.
async function create() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16, quality: 'best' }));
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show app', click: appWindow.show }, { type: 'separator' }, { label: 'Quit', click: quit }]));
  if (process.platform !== 'darwin') tray.on('click', appWindow.show);
  tooltip(activity.count());
  activity.on('count', tooltip);
}

module.exports = { create, quit };
