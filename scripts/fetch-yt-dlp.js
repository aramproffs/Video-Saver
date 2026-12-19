// Downloads the yt-dlp release binary for the target OS into bin/ (bundled via extraResources).
// Usage: node scripts/fetch-yt-dlp.js [platform] [arch] [--force]
// Platform "android": the Python build and its version, as resources of the Android engine. They replace
// the old copy inside youtubedl-android; VideoEnginePlugin.kt reads the version.
const fs = require('fs');
const path = require('path');

const [platform = process.platform, arch = process.arch] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const assets = {
  win32: 'yt-dlp.exe',
  darwin: 'yt-dlp_macos',
  linux: arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux',
  android: 'yt-dlp',
};
const androidRes = path.join(__dirname, '..', 'mobile', 'android', 'engine', 'src', 'main', 'res');
const out = platform === 'android' ? path.join(androidRes, 'raw', 'ytdlp') : path.join(__dirname, '..', 'bin', platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

(async () => {
  if (fs.existsSync(out) && !process.argv.includes('--force')) return console.log(`yt-dlp already in ${out}`);
  // The latest release's page redirects to .../releases/tag/<version>.
  const version = (await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest')).url.match(/\/tag\/([\d.]+)$/)?.[1];
  if (!version) throw new Error('yt-dlp download failed: the latest version could not be read');
  const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/download/${version}/${assets[platform]}`);
  if (!res.ok) throw new Error(`yt-dlp download failed: HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  fs.chmodSync(out, 0o755);
  if (platform === 'android') {
    fs.mkdirSync(path.join(androidRes, 'values'), { recursive: true });
    fs.writeFileSync(path.join(androidRes, 'values', 'ytdlp.xml'), `<resources><string name="ytdlp_version" translatable="false">${version}</string></resources>\n`);
  }
  console.log(`yt-dlp ${version} saved to ${out}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
