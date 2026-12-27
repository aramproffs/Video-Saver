// A QR code (ISO 18004) of a short text, for "Send to your phone": byte mode, error correction M, versions 1 to 9 (up to
// 180 characters). qr(text) gives its rows of booleans, true for dark.

// Per version at level M: error correction bytes a block, then its blocks as [how many, data bytes each].
const BLOCKS = [[10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

// Reed-Solomon over GF(256).
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) (EXP[i] = x), (LOG[x] = i), (x = x & 128 ? (x << 1) ^ 285 : x << 1);
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function correction(data, count) {
  let poly = [1];
  for (let i = 0; i < count; i++) {
    const next = [...poly, 0];
    poly.forEach((c, j) => (next[j + 1] ^= times(c, EXP[i])));
    poly = next;
  }
  const rest = [...data, ...Array(count).fill(0)];
  data.forEach((_d, i) => {
    const lead = rest[i];
    if (lead) poly.forEach((c, j) => (rest[i + j] ^= times(c, lead)));
  });
  return rest.slice(data.length);
}

const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (_r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];

// How hard a code would be to read: runs, blocks, shapes like the corners' and too much of one color.
function penalty(m) {
  const n = m.length;
  let score = 0, dark = 0;
  const lines = [...m, ...m.map((_r, i) => m.map((r) => r[i]))];
  for (const line of lines) {
    const s = line.map((x) => (x ? 1 : 0)).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
    for (let i = 0; i + 11 <= n; i++) if (['10111010000', '00001011101'].includes(s.slice(i, i + 11))) score += 40;
  }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  return score + 10 * Math.floor(Math.abs((dark * 20) / (n * n) - 10));
}

export function qr(text, mask) {
  const bytes = [...new TextEncoder().encode(text)];
  const room = (v) => BLOCKS[v - 1].slice(1).reduce((n, [count, size]) => n + count * size, 0);
  let version = 1;
  while (version <= BLOCKS.length && room(version) < bytes.length + 2) version++;
  if (version > BLOCKS.length) throw new Error('This text is too long for the code.');

  // The data: its kind (bytes), its length, then itself, filled up with 236 and 17.
  const bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < room(version); i++) data.push(i % 2 ? 17 : 236);
  const [ecc, ...groups] = BLOCKS[version - 1];
  const blocks = [];
  for (const [count, size] of groups) for (let i = 0; i < count; i++) blocks.push(data.splice(0, size));
  const checks = blocks.map((b) => correction(b, ecc));
  const mixed = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) if (i < b.length) mixed.push(b[i]);
  for (let i = 0; i < ecc; i++) for (const c of checks) mixed.push(c[i]);
  const stream = mixed.map((b) => b.toString(2).padStart(8, '0')).join('');

  // The fixed shapes: the corners' squares, the alignment squares and the dotted lines.
  const n = 17 + 4 * version;
  const base = Array.from({ length: n }, () => Array(n).fill(null));
  const put = (r, c, on) => r >= 0 && c >= 0 && r < n && c < n && (base[r][c] = on);
  for (const [y, x] of [[0, 0], [0, n - 7], [n - 7, 0]])
    for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) put(y + r, x + c, r >= 0 && c >= 0 && r < 7 && c < 7 && (r % 6 === 0 || c % 6 === 0 || (r > 1 && r < 5 && c > 1 && c < 5)));
  for (const y of ALIGN[version - 1])
    for (const x of ALIGN[version - 1]) if (base[y][x] === null) for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) put(y + r, x + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i++) (base[6][i] ??= i % 2 === 0), (base[i][6] ??= i % 2 === 0);
  base[n - 8][8] = true;
  // Which mask, at level M (bits 00), with its own correction; from version 7 also which version.
  const code = (value, size, poly) => {
    let v = value << size;
    for (let i = v.toString(2).length - 1; i >= size; i--) if ((v >> i) & 1) v ^= poly << (i - size);
    return (value << size) | v;
  };
  const inform = (m, which) => {
    const f = code(which, 10, 0x537) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = !!((f >> i) & 1);
      m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = on;
      m[8][i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i] = on;
    }
    if (version < 7) return;
    const v = code(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) m[Math.floor(i / 3)][(i % 3) + n - 11] = m[(i % 3) + n - 11][Math.floor(i / 3)] = !!((v >> i) & 1);
  };
  inform(base, 0); // so that its places are taken

  const drawn = (which) => {
    const m = base.map((r) => [...r]);
    let at = 0;
    for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
      if (right === 6) right--;
      for (let i = 0; i < n; i++)
        for (const c of [right, right - 1]) {
          const r = up ? n - 1 - i : i;
          if (base[r][c] === null) m[r][c] = (stream[at++] === '1') !== !MASKS[which](r, c); // turned over where the mask is 0
        }
    }
    inform(m, which);
    return m;
  };
  if (mask !== undefined) return drawn(mask);
  return MASKS.map((_m, i) => drawn(i)).reduce((best, m) => (penalty(m) < penalty(best) ? m : best));
}
