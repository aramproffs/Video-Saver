const { app, BrowserWindow, session } = require('electron');
const cookies = require('../downloader/cookies');
const appWindow = require('./app-window');

// Settings > Sign-in cookies > Sign in: the site's own page in a small window, in a browser session of its own that is
// gone with the window. The password is typed there, on the site; the app takes only the cookies the site sets. For the
// five sites it knows, the window closes by itself once the sign-in cookie is there; for one the user added, closing the
// window says that it is done. The title is always the address one types into.
let open = null; // one at a time
let count = 0;

// Resolves whether cookies of the site were saved.
function signIn(site) {
  if (open) return open.win.focus(), Promise.resolve(false);
  const own = session.fromPartition(`sign-in-${++count}`); // in memory only
  own.setUserAgent(own.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[\w-]+\/[\d.]+/g, '')); // a plain browser's, without the app's name
  own.setPermissionRequestHandler((_wc, _what, answer) => answer(false));
  own.on('will-download', (e) => e.preventDefault());
  const options = { width: 480, height: 720, autoHideMenuBar: true, webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false } };
  const win = new BrowserWindow({ ...options, parent: appWindow.get() || undefined, title: site });
  open = { win };
  const known = !!cookies.signedInCookie(site);
  const guard = (w) => {
    const name = () => {
      try {
        w.setTitle(`${new URL(w.webContents.getURL()).host}${known ? '' : ' (close this window when you are signed in)'}`);
      } catch {}
    };
    w.on('page-title-updated', (e) => (e.preventDefault(), name()));
    w.webContents.on('did-navigate', name);
    w.webContents.on('will-navigate', (e, url) => !/^https:/i.test(url) && e.preventDefault());
    // "Sign in with Google" and the like open a window of their own.
    w.webContents.setWindowOpenHandler(({ url }) => (/^(https:|about:blank)/i.test(url) ? { action: 'allow', overrideBrowserWindowOptions: { ...options, parent: w } } : { action: 'deny' }));
    w.webContents.on('did-create-window', guard);
  };
  guard(win);
  const take = async () => cookies.saveSite(site, (await own.cookies.get({})).map((c) => ({ domain: c.domain, path: c.path, secure: c.secure, expires: c.expirationDate || 0, name: c.name, value: c.value })));
  return new Promise((resolve) => {
    let saved = false;
    let timer;
    own.cookies.on('changed', (_e, c, _why, removed) => {
      if (removed || !c.value || !cookies.isSignedIn(site, c)) return;
      clearTimeout(timer); // the site sets the others within a moment
      timer = setTimeout(() => win.isDestroyed() || win.close(), 2500);
    });
    let taken = false;
    win.on('close', async (e) => {
      if (taken) return;
      e.preventDefault();
      taken = true;
      clearTimeout(timer);
      saved = await take().catch(() => false);
      win.destroy();
      if (appWindow.quitting()) app.quit(); // holding the window back stopped the quit, and a Mac's app would stay without one
    });
    win.on('closed', () => {
      open = null;
      own.clearStorageData().catch(() => {});
      resolve(saved);
    });
    win.loadURL(cookies.pageOf(site)).catch(() => {}); // no connection: the window says so
  });
}

module.exports = { signIn };
