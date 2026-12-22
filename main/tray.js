const path = require('path');
const { app, Tray, Menu, nativeImage, dialog, clipboard } = require('electron');
const appWindow = require('./app-window');
const activity = require('./activity');

let tray = null;

function tooltip(n) {
  tray.setToolTip(n ? `Media Saver: ${n} active download${n > 1 ? 's' : ''}` : 'Media Saver: no active downloads');
}

// Quitting mid-download (here, by closing the window or Cmd+Q: main.js) asks first; the download then shows as
// Interrupted with Resume next time, and Up next is kept.
let asking = false;
async function ask() {
  if (asking) return false;
  if (activity.count()) {
    const win = appWindow.get();
    asking = true;
    if (win && !win.isVisible()) appWindow.show(); // hidden in the tray: the question would be hidden with it
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      buttons: ['Quit', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'A download is in progress.',
      detail: 'Quit anyway? You can resume it the next time you open the app.',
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

// The menu: Show app, Paste link, Open save folder, Pause or Resume and Quit. The page has the Pause button (it also
// holds what Resume does), so it says which of the two its button is now ('' for none, setPause) and presses it.
let pause = '';
const tell = (command, text) => appWindow.get()?.webContents.send('tray:command', command, text);
function menu(openFolder) {
  return Menu.buildFromTemplate([
    { label: 'Show app', click: appWindow.show },
    { type: 'separator' },
    // Read here: the page may read the clipboard only once its window has the focus.
    { label: 'Paste link', click: async () => (appWindow.show(), tell('paste', await clipboard.readText().catch(() => ''))) },
    { label: 'Open save folder', click: openFolder },
    { label: `${pause || 'Pause'} download`, enabled: !!pause, click: () => tell('pause') },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]);
}
let openSaveFolder = () => {};
function setPause(label) {
  pause = ['Pause', 'Resume'].includes(label) ? label : '';
  tray?.setContextMenu(menu(openSaveFolder));
}

// Tray (Windows, Linux) or menu bar (macOS) icon. Read from the bundled
// build/icon.png, not the exe: Windows serves exe icons from a cache that can stay stale.
// openFolder: opens the save folder.
async function create(openFolder) {
  openSaveFolder = openFolder;
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16, quality: 'best' }));
  tray.setContextMenu(menu(openFolder));
  if (process.platform !== 'darwin') tray.on('click', appWindow.show);
  tooltip(activity.count());
  activity.on('count', tooltip);
}

module.exports = { create, quit, setPause };
