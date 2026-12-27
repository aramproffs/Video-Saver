const { app, BrowserWindow, Menu, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');

// Renamed from Video Saver: its data folder (settings, history, engine) moves to the new name once,
// before anything reads it. If it cannot be moved, the old folder stays in use.
const legacy = path.join(app.getPath('appData'), 'Video Saver');
if (!fs.existsSync(path.join(app.getPath('userData'), 'settings.json')) && fs.existsSync(path.join(legacy, 'settings.json'))) {
  try {
    // Electron may already have made the new folder (empty), and Windows will not rename onto it.
    // rmdirSync only removes an empty folder; one with files throws and the old folder stays in use.
    if (fs.existsSync(app.getPath('userData'))) fs.rmdirSync(app.getPath('userData'));
    fs.renameSync(legacy, app.getPath('userData'));
  } catch {
    app.setPath('userData', legacy);
  }
}

// One app at a time: a second one (started again while this one sits in the tray) would overwrite this
// one's settings and history. It shows this window instead, before it reads or writes anything.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

const settings = require('./settings');
const store = require('./history-store');
const thumbs = require('./thumbs');
const { useSystemProxy } = require('./proxy');
// A download that failed last time cannot be resumed (migrate drops it): its partial files go too, unless an
// unfinished download uses the same name.
const { dropFiles } = require('./jobs');
for (const h of store.all()) if (h?.status === 'failed') dropFiles(h);
store.migrate();
const binaries = require('../downloader/binaries');
const prefs = require('./prefs');
const appWindow = require('./app-window');
const activity = require('./activity');
const tray = require('./tray');
const taskbar = require('./taskbar');
const { clipboard } = require('electron');
// Started again: this window shows. From the taskbar icon's menu (Windows) it also does what was chosen there.
// So it does with the page the browser's bookmark sends (browser-link.js), which loads as a pasted link.
const browserLink = require('./browser-link');
const follow = async (what, page = '') => {
  if (what === 'folder') return openSaveFolder();
  appWindow.show();
  if (page || what === 'paste') appWindow.get()?.webContents.send('tray:command', 'paste', page || (await clipboard.readText().catch(() => '')));
};
app.on('second-instance', (_e, argv) => follow(taskbar.asked(argv), browserLink.asked(argv)));
// A Mac says it this way, also when the link starts the app.
let early = '';
app.on('open-url', (e, link) => {
  e.preventDefault();
  const page = browserLink.pageOf(link);
  if (started) follow('', page);
  else early = page;
});
const windowState = require('./window-state');
const { openSaveFolder } = require('./ipc');

// Window color before the page paints: each theme's --bg (tokens.css) as hex.
function windowColor() {
  const t = settings.get().theme;
  const theme = t === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : t;
  return { dark: '#121416', 'dark-blue': '#0c1626' }[theme] || '#f3f6f8';
}

// Not needed for the first screen, so it runs once the window is up. Each task runs on its own:
// one that fails never stops the others or the app.
let started = false;
function afterFirstScreen() {
  const tasks = [
    () => tray.create(openSaveFolder),
    () => taskbar.menu(),
    () => require('./hotkey').set(prefs.get().hotkey) || setTimeout(() => appWindow.get()?.webContents.send('tray:command', 'hotkey-taken'), 1500), // once the page listens
    () => (taskbar.asked(process.argv) || browserLink.asked(process.argv) || early) && setTimeout(follow, 1500, taskbar.asked(process.argv), browserLink.asked(process.argv) || early), // once the page listens
    () => settings.held() || thumbs.prune(store.all()), // the history is not known yet
    () => require('./updater').start(),
    () => setTimeout(() => binaries.update(prefs.get().engineChannel), 10000), // later still, so it does not compete with the first link fetch
  ];
  for (const task of tasks) {
    try {
      task();
    } catch (e) {
      console.error(e);
    }
  }
}

function createWindow() {
  const state = windowState.load();
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 480,
    minHeight: 560,
    title: 'Media Saver',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: windowColor(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  appWindow.set(win);
  if (state.maximized) win.maximize();
  windowState.track(win);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    if (!started) setTimeout(afterFirstScreen, 0);
    started = true;
  });
  // "Keep running in the tray" (pref minimizeToTray): minimizing or closing hides the window and downloads keep running.
  // macOS always keeps running when the window closes (hidden, so the queue and progress stay; the Dock icon shows it,
  // Cmd+Q quits) and minimizes to the Dock as usual, so the switch is not shown there.
  const mac = process.platform === 'darwin';
  const keepRunning = () => (mac || prefs.get().minimizeToTray) && !appWindow.quitting();
  win.on('minimize', () => !mac && keepRunning() && win.hide());
  win.on('close', (e) => {
    if (keepRunning()) {
      e.preventDefault();
      return win.hide();
    }
    // Closing quits: mid-download it asks first, like the tray's Quit.
    if (appWindow.quitting() || !activity.count()) return;
    e.preventDefault();
    tray.quit();
  });
  win.on('session-end', appWindow.allowQuit); // Windows shutting down or logging off: no question
  win.on('focus', useSystemProxy);

  // A dropped link must never navigate the app away from its own page.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Windows notifications use the installer's shortcut ID; in development Electron's default is kept.
if (app.isPackaged) app.setAppUserModelId('app.videosaver.desktop');

// Without Electron's own menu, whose keys work also while it is hidden: Ctrl+R would load the page anew during a download. A Mac
// needs one for its usual keys (Cmd+C, Cmd+Q).
Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);

app.whenReady().then(() => {
  useSystemProxy();
  thumbs.register();
  require('./sound').register();
  require('./media').register();
  require('./watch').register();
  binaries.prepare(); // copy yt-dlp if needed (first run only)
  createWindow();
  // macOS Dock icon: shows the hidden window (once it has first painted).
  app.on('activate', () => (BrowserWindow.getAllWindows().length ? started && appWindow.show() : createWindow()));
});

// Cmd+Q, the Dock's Quit or a shutdown: the window's close must not turn into a hide. Mid-download it asks
// first, as the tray's Quit does (Windows emits none of this on shutdown).
app.on('before-quit', (e) => {
  if (appWindow.quitting() || !activity.count()) return appWindow.allowQuit();
  e.preventDefault();
  tray.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
