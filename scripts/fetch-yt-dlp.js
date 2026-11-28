// Downloads the yt-dlp release binary for the target OS into bin/ (bundled via extraResources).
// Usage: node scripts/fetch-yt-dlp.js [platform] [arch] [--force]
const fs = require('fs');
const path = require('path');

const [platform = process.platform, arch = process.arch] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const assets = {
  win32: 'yt-dlp.exe',
  darwin: 'yt-dlp_macos',
  linux: arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux',
};
const out = path.join(__dirname, '..', 'bin', platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

(async () => {
  if (fs.existsSync(out) && !process.argv.includes('--force')) return console.log(`yt-dlp already in ${out}`);
  const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assets[platform]}`);
  if (!res.ok) throw new Error(`yt-dlp download failed: HTTP ${res.status}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  fs.chmodSync(out, 0o755);
  console.log(`yt-dlp saved to ${out}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
