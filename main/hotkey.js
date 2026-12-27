const { globalShortcut, clipboard } = require('electron');
const appWindow = require('./app-window');

// Settings > Miscellaneous > Shortcut that works anywhere: these keys, pressed in any program, open the app with the link that
// was copied last. Nothing is read from the clipboard before they are pressed.
let keys = '';

// Returns whether the keys could be taken ('' frees them): another program may have them.
function set(wanted) {
  if (keys) globalShortcut.unregister(keys);
  keys = '';
  if (!wanted) return true;
  try {
    if (!globalShortcut.register(wanted, press)) return false;
  } catch {
    return false; // not a combination this system knows
  }
  keys = wanted;
  return true;
}

async function press() {
  const text = await clipboard.readText().catch(() => '');
  appWindow.show();
  appWindow.get()?.webContents.send('tray:command', 'paste', text);
}

module.exports = { set };
