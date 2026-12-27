// "Send to your phone…" in Recent downloads: one download, served to the phone that scans the code, over the Wi-Fi both are
// on. Only while the window with the code is open, only to who has the address in it (a random part of it), only these files.
const http = require('http');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OFFLINE = 'This computer is not on a network. Connect it to the same Wi-Fi as your phone.';
const TYPES = { '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.srt': 'application/x-subrip', '.txt': 'text/plain; charset=utf-8' };

// The address of this computer in its own network: the one it reaches others from, else the likeliest of its adapters.
const LOCAL = /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./;
const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|docker|wsl|loopback|tailscale|zerotier|vpn|tun|tap|utun|bridge/i;
async function addressOf() {
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })));
  const real = all.filter((a) => LOCAL.test(a.address) && !VIRTUAL.test(a.name));
  const used = await new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const end = (v) => (socket.close(), resolve(v));
    socket.once('error', () => end(''));
    socket.connect(53, '192.0.2.1', () => end(socket.address().address)); // nothing is sent: it only picks the adapter
  });
  return (real.find((a) => a.address === used) || real.find((a) => /^192\.168\./.test(a.address)) || real[0] || all.find((a) => LOCAL.test(a.address)))?.address || '';
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const bytes = (n) => (n >= 1e9 ? `${(n / 1073741824).toFixed(1)} GB` : n >= 1048576 ? `${Math.round(n / 1048576)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const page = (files) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Media Saver</title><style>
:root{color-scheme:light dark;--bg:#f3f6f8;--panel:#fdfefe;--text:#16191c;--quiet:#52585e;--line:#dfe4e8;--on:#fafdfe;--accent:#0f6288}@media(prefers-color-scheme:dark){:root{--bg:#121416;--panel:#1b1e20;--text:#e7eaec;--quiet:#a3a9af;--line:#2c3033;--on:#0c1114;--accent:#79b5d2}}
*{box-sizing:border-box}body{margin:0;padding:24px 16px;font:16px/1.5 system-ui,sans-serif;color:var(--text);background:var(--bg)}main{max-width:480px;margin:0 auto}h1{margin:0 0 16px;font-size:20px}ul{margin:0;padding:0;list-style:none}li{margin-bottom:12px;padding:16px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
p{margin:0;overflow-wrap:anywhere}small{display:block;margin:2px 0 14px;font-size:14px;color:var(--quiet)}a{display:grid;place-items:center;min-height:48px;font-weight:600;color:var(--on);background:var(--accent);border-radius:8px;text-decoration:none}</style></head><body><main><h1>From your computer</h1><ul>${files.map((f, i) => `<li><p dir="auto">${esc(f.name)}</p><small>${bytes(f.size)}</small><a href="${i}/${encodeURIComponent(f.name)}" download="${esc(f.name)}">Save to this phone</a></li>`).join('')}</ul><p><small>Keep the window with the code open on your computer until it is saved.</small></p></main></body></html>`;

let server = null;

function stop() {
  server?.close();
  server?.closeAllConnections();
  server = null;
}

// paths: the files; tell({ state: 'opened' | 'sending' | 'sent', percent }). Resolves { url, name, size, count }.
async function share(paths, tell) {
  stop();
  const files = paths.map((file) => ({ file, name: path.basename(file), size: fs.statSync(file).size }));
  const host = await addressOf();
  if (!host) throw new Error(OFFLINE);
  const key = crypto.randomBytes(9).toString('base64url');
  const sent = files.map(() => 0); // how far each file got
  const total = files.reduce((n, f) => n + f.size, 0);
  let last = 0;
  const progress = (now) => {
    const done = sent.reduce((a, b) => a + b, 0);
    if (done < total && Date.now() - last < 200 && !now) return;
    last = Date.now();
    tell(done >= total ? { state: 'sent' } : { state: 'sending', percent: total ? done / total : 0 });
  };
  const me = (server = http.createServer((req, res) => {
    const end = (status, headers = {}, body = '') => (res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers }), res.end(req.method === 'HEAD' ? '' : body));
    const [, asked, n] = (req.url || '').split('?')[0].split('/');
    if (!/^(GET|HEAD)$/.test(req.method) || asked !== key) return end(404);
    if (n === undefined) return end(302, { location: `/${key}/` });
    if (n === '') return tell({ state: 'opened' }), end(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" }, page(files));
    const f = /^\d+$/.test(n) && files[n];
    if (!f) return end(404);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let from = 0, to = f.size - 1;
    if (f.size && range && (range[1] || range[2])) {
      if (range[1]) [from, to] = [Number(range[1]), Math.min(to, range[2] ? Number(range[2]) : to)];
      else from = Math.max(0, f.size - Number(range[2]));
      if (from > to) return end(416, { 'content-range': `bytes */${f.size}` });
    }
    const part = from > 0 || to < f.size - 1;
    res.writeHead(part ? 206 : 200, {
      'content-type': TYPES[path.extname(f.name).toLowerCase()] || 'application/octet-stream', 'content-length': to - from + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="${f.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      ...(part && { 'content-range': `bytes ${from}-${to}/${f.size}` }),
    });
    if (req.method === 'HEAD') return res.end();
    if (!f.size) return progress(true), res.end(); // an empty file
    const stream = fs.createReadStream(f.file, { start: from, end: to });
    let at = from;
    stream.on('data', (d) => {
      at += d.length;
      sent[n] = Math.max(sent[n], at === f.size ? at - 1 : at); // the last bit counts once the phone has it
      progress();
    });
    stream.on('error', () => res.destroy()); // moved or deleted meanwhile
    res.on('finish', () => at === f.size && ((sent[n] = f.size), progress(true)));
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }));
  await new Promise((resolve, reject) => me.once('error', () => reject(new Error(OFFLINE))).listen(0, host, resolve));
  me.on('error', () => {});
  return { url: `http://${host}:${me.address().port}/${key}/`, name: files.length > 1 ? path.basename(path.dirname(files[0].file)) : files[0].name, size: total, count: files.length };
}

module.exports = { share, stop };
