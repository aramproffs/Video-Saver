const path = require('path');
const { app, Tray, Menu, nativeImage, dialog } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');

let tray = null;

function tooltip(n) {
  tray.setToolTip(n ? `Media Saver: ${n} active download${n > 1 ? 's' : ''}` : 'Media Saver: no active downloads');
}

// Quitting mid-download (here, by closing the window or Cmd+Q: main.js) asks first; the download then shows as
// Interrupted with Resume next time. Downloads waiting in Up next are not kept, which it says too.
let asking = false;
async function ask() {
  if (asking) return false;
  const running = activity.count();
  const queued = activity.waiting();
  if (running || queued) {
    const win = appWindow.get();
    asking = true;
    if (win && !win.isVisible()) appWindow.show(); // hidden in the tray: the question would be hidden with it
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: running ? 'A download is in progress.' : `${queued === 1 ? 'A download is' : `${queued} downloads are`} waiting in Up next.`,
      detail: ['Quit anyway?', running && 'You can resume it the next time you open the app.', queued && `Up next (${queued}) is not kept: add ${queued === 1 ? 'it' : 'them'} again after.`].filter(Boolean).join(' '),
    }).finally(() => (asking = false));
    if (response !== 0) return false;
  }
  return true;
}

async function quit() {
  if (!(await ask())) return;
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

module.exports = { create, quit, ask };
