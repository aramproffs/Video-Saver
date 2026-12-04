// The one app window, shared by the tray, notifications and the taskbar progress.
let win = null;
let quitting = false;

function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

module.exports = {
  set: (w) => (win = w),
  get: () => win,
  show,
  // Set before a real quit, so "Keep running in the tray" does not turn the close into a hide.
  quitting: () => quitting,
  allowQuit: () => (quitting = true),
};
