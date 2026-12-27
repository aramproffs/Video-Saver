// Assembles www/ for Capacitor: the shared UI (renderer/) as is, plus mobile/web/android-api.js
// bundled with the shared downloader/ code. In that bundle only the process layer and Node
// built-ins are swapped for Android versions; everything else is the same code as on desktop.
// www/ is build output (gitignored); the sources stay where they are.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const www = path.join(root, 'www');
const web = path.join(root, 'mobile', 'web');

// What the Android bundle swaps: Node built-ins for mobile/web/shims/, the process layer of
// downloader/ for mobile/web/, and main/'s storage pieces for mobile/web/host/.
const SHIMS = { fs: 'fs', path: 'path', events: 'events', crypto: 'crypto', electron: 'electron', child_process: 'empty' };
const SWAPS = {
  downloader: { runner: 'runner.js', speed: 'speed.js', binaries: 'shims/empty.js', http: 'http.js', ffmpeg: 'ffmpeg.js', 'text-file': 'text-file.js', 'cookie-store': 'cookie-store.js', 'music-model': 'music-model.js' },
  main: { settings: 'host/settings.js', thumbs: 'host/thumbs.js', publish: 'host/publish.js', network: 'host/network.js' },
};
const androidHost = {
  name: 'android-host',
  setup(build) {
    build.onResolve({ filter: /^(fs|path|events|crypto|electron|child_process)$/ }, (a) => ({ path: path.join(web, 'shims', `${SHIMS[a.path]}.js`) }));
    build.onResolve({ filter: /^\.\/[\w-]+$/ }, (a) => {
      const folder = path.basename(path.dirname(a.importer));
      const swap = path.dirname(a.importer) === path.join(root, folder) && SWAPS[folder]?.[a.path.slice(2)];
      return swap ? { path: path.join(web, swap) } : undefined;
    });
  },
};

fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(path.join(root, 'renderer'), www, { recursive: true });
// On a phone the link box does not take the focus at start: that would open the keyboard. Android loads nothing over plain http:
// a picture with such an address is asked for over https.
const page = path.join(www, 'index.html');
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(' autofocus', '').replace("default-src 'self'", "upgrade-insecure-requests; default-src 'self'"));
// The license and third-party notices travel inside the APK (GPL-3.0).
for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) fs.copyFileSync(path.join(root, f), path.join(www, f));
// Sounds, with a list of them (the WebView cannot read a folder).
const sounds = path.join(www, 'assets', 'sounds');
fs.cpSync(path.join(root, 'assets', 'sounds'), sounds, { recursive: true });
fs.writeFileSync(path.join(sounds, 'files.json'), JSON.stringify(fs.readdirSync(sounds).filter((n) => /\.(mp3|wav|ogg|m4a)$/i.test(n))));
esbuild
  .build({
    entryPoints: [path.join(web, 'android-api.js')],
    outfile: path.join(www, 'mobile', 'android-api.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    plugins: [androidHost],
    inject: [path.join(web, 'shims', 'buffer.js')], // global Buffer for main/history-lock.js
    define: { 'process.pid': '0', 'process.platform': '"android"' }, // main/jobs.js names its folder probe file after the first; downloader/filename.js
    logLevel: 'warning',
  })
  .then(() => console.log('www/ assembled: renderer/ + mobile/web/android-api.js bundle'))
  .catch(() => process.exit(1));
