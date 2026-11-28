const { screen } = require('electron');
const settings = require('./settings');

const DEFAULT = { width: 560, height: 680 };

// The saved bounds, if the title bar would still land on a connected display; otherwise only
// the size, so Electron centers the window on the primary display.
function load() {
  const s = settings.get().windowState;
  if (!s) return { ...DEFAULT };
  const { x, y, width, height, maximized } = s;
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) => x < a.x + a.width - 64 && x + width > a.x + 64 && y >= a.y - 8 && y < a.y + a.height - 48);
  return onScreen ? { x, y, width, height, maximized } : { width, height, maximized };
}

// Saves size, position and maximized state (the normal bounds, so un-maximizing restores them).
function track(win) {
  const save = () => !win.isDestroyed() && settings.save({ windowState: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
  let timer;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) win.on(event, later);
  win.on('close', save);
}

module.exports = { load, track };
