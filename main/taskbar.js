const { app, nativeImage, nativeTheme } = require('electron');
const appWindow = require('./app-window');

// Windows: Pause or Resume and Cancel under the taskbar icon's preview while a download runs, and "Paste link" and "Open
// save folder" on a right-click on the icon (the app is started once more with that argument, which the one that runs
// gets: main.js).
const ARGS = { '--paste-link': 'paste', '--open-folder': 'folder' };
const windows = process.platform === 'win32';

// A 16 px icon (drawn at 2x) from a test of each point; Windows gives these buttons no icons of its own.
function icon(inside) {
  const n = 32;
  const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors;
  const pixels = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (inside(x + 0.5, y + 0.5)) pixels.set(dark ? [255, 255, 255, 255] : [32, 32, 32, 255], (y * n + x) * 4);
  return nativeImage.createFromBitmap(pixels, { width: n, height: n, scaleFactor: 2 });
}
const SHAPES = {
  Pause: (x, y) => y > 6 && y < 26 && ((x > 8 && x < 14) || (x > 18 && x < 24)),
  Resume: (x, y) => x > 9 && x < 26 && Math.abs(y - 16) < ((26 - x) * 10) / 17,
  Cancel: (x, y) => x > 7 && x < 25 && y > 7 && y < 25 && (Math.abs(x - y) < 2.6 || Math.abs(x + y - 32) < 2.6),
};

// pause: the page's button as it is now, '' while it is off; running: whether a download runs (Cancel then works).
function buttons(pause, running) {
  if (!windows) return;
  const press = (command) => () => appWindow.get()?.webContents.send('tray:command', command);
  const button = (name, command, on) => ({ tooltip: name, icon: icon(SHAPES[name]), click: press(command), flags: on ? [] : ['disabled'] });
  appWindow.get()?.setThumbarButtons(running ? [button(pause || 'Pause', 'pause', !!pause), button('Cancel', 'cancel', true)] : []);
}

function menu() {
  if (!windows || !app.isPackaged) return; // in development the program is Electron itself
  const task = (title, description, args) => ({ program: process.execPath, arguments: args, iconPath: process.execPath, iconIndex: 0, title, description });
  app.setUserTasks([task('Paste link', 'Opens Media Saver with the link you copied', '--paste-link'), task('Open save folder', 'Opens the folder your downloads go to', '--open-folder')]);
}

// What the app was started with: 'paste', 'folder' or ''.
const asked = (argv) => ARGS[argv.find((a) => ARGS[a])] || '';

module.exports = { buttons, menu, asked };
