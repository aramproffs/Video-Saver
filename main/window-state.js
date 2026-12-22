const { screen } = require('electron');
const settings = require('./settings');

// Wide enough for the two columns (base.css: from 1100 px) with a history row's icons, as far as the display allows.
const DEFAULT = { width: 1280, height: 760 };
const first = () => {
  const { workArea: a } = screen.getPrimaryDisplay();
  return { width: Math.min(DEFAULT.width, a.width), height: Math.min(DEFAULT.height, a.height) };
};
// The size every window started with before that (one column): a window still that size was never resized.
const untouched = (s) => s.width === 560 && s.height === 680 && !s.maximized;

// The saved bounds, if the title bar would still land on a connected display; otherwise only
// the size, so Electron centers the window on the primary display. Never larger than that display (it was saved on a
// bigger one), but for the few pixels a window's borders reach over its edge.
function load() {
  const s = settings.get().windowState;
  if (!s || untouched(s)) return first();
  const { x, y, width, height, maximized } = s;
  const on = screen.getAllDisplays().find(({ workArea: a }) => x < a.x + a.width - 64 && x + width > a.x + 64 && y >= a.y - 8 && y < a.y + a.height - 48);
  const a = (on || screen.getPrimaryDisplay()).workArea;
  const fits = width <= a.width + 16 && height <= a.height + 16;
  const size = fits ? { width, height } : { width: Math.min(width, a.width), height: Math.min(height, a.height) };
  if (!on) return { ...size, maximized };
  return fits ? { x, y, ...size, maximized } : { x: Math.max(a.x, Math.min(x, a.x + a.width - size.width)), y: Math.max(a.y, Math.min(y, a.y + a.height - size.height)), ...size, maximized };
}

// Saves size, position and maximized state (the normal bounds, so un-maximizing restores them). Minimized (also into
// the tray), a window does not say that it was maximized: what it was before counts.
function track(win) {
  let maximized = win.isMaximized();
  const save = () => {
    if (win.isDestroyed()) return;
    if (!win.isMinimized()) maximized = win.isMaximized();
    settings.save({ windowState: { ...win.getNormalBounds(), maximized } });
  };
  let timer;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  };
  for (const event of ['resize', 'move', 'maximize', 'unmaximize']) win.on(event, later);
  win.on('maximize', () => (maximized = true)); // minimized within the half second
  win.on('unmaximize', () => win.isMinimized() || (maximized = false));
  win.on('close', save);
}

module.exports = { load, track };
