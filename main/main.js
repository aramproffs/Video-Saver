const { app, BrowserWindow } = require('electron');
const path = require('path');
const settings = require('./settings');
const store = require('./history-store');
const thumbs = require('./thumbs');
store.migrate();
thumbs.prune(store.all());
const binaries = require('../downloader/binaries');
const prefs = require('./prefs');
const appWindow = require('./app-window');
const tray = require('./tray');
const windowState = require('./window-state');
require('./ipc');

function createWindow() {
  const state = windowState.load();
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 480,
    minHeight: 560,
    title: 'Video Saver',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: settings.get().theme === 'dark' ? '#1c2023' : '#f8fafb',    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  appWindow.set(win);
  if (state.maximized) win.maximize();
  windowState.track(win);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // "Minimize to tray": minimizing or closing hides the window and downloads keep running.
  // macOS keeps its standard behavior (the app stays running in the menu bar when the window closes).
  const toTray = () => process.platform !== 'darwin' && prefs.get().minimizeToTray && !appWindow.quitting();
  win.on('minimize', () => toTray() && win.hide());
  win.on('close', (e) => {
    if (!toTray()) return;
    e.preventDefault();
    win.hide();
  });
  // A dropped link must never navigate the app away from its own page.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Windows notifications use the installer's shortcut ID; in development Electron's default is kept.
if (app.isPackaged) app.setAppUserModelId('app.videosaver.desktop');

app.whenReady().then(() => {
  thumbs.register();
  createWindow();
  tray.create();
  binaries.prepare();
  require('./updater').start();
  app.on('activate', () => BrowserWindow.getAllWindows().length || createWindow());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
