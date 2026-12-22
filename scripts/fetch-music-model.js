// Downloads Remove music's model, UVR-MDX-NET Voc_FT (ONNX, 67 MB), into models/ (runs on postinstall; gitignored).
// The desktop builds bundle it as resources/models (extraResources), the Android APK as an engine asset.
// The file is checked against its SHA-256. Usage: node scripts/fetch-music-model.js [--force]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NAME = 'UVR-MDX-NET-Voc_FT.onnx';
const URL = `https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/${NAME}`;
const SHA256 = '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111';
const out = path.join(__dirname, '..', 'models', NAME);

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

(async () => {
  // One that is not whole (the disk was full, the script stopped) is fetched again.
  if (fs.existsSync(out) && !process.argv.includes('--force') && sha(fs.readFileSync(out)) === SHA256) return console.log(`Music remover model already in ${out}`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`Music remover model download failed: HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  if (sha(data) !== SHA256) throw new Error('Music remover model download failed: the file is not the expected one');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, data);
  console.log(`Music remover model saved to ${out}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
