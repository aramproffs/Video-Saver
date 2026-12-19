// Remove music, desktop: runs the UVR-MDX-NET Voc_FT model (ONNX Runtime) over raw 44.1 kHz stereo float32
// audio and writes the voices alone, in a child process of its own (music-model.js starts it), so its memory
// is freed when it ends and a cancel kills it. Prints "P|<0..1>" after each segment.
// Usage: node music-worker.js <model.onnx> <input.raw> <output.raw> <reset: 1 | 0>
// The same steps as UVR's MDX-Net separation: segments of 256 STFT frames (n_fft 7680, hop 1024, the lowest
// 3072 bins), each trimmed by n_fft/2 at both ends; the voices scaled by the model's compensation (1.021).
// reset 1: the model is loaded again every RESET_SECONDS of audio, which keeps memory low but is slower.
// mobile/android/engine/.../MusicRemover.kt is the Android copy of these steps.
const fs = require('fs');
const ort = require('onnxruntime-node');

const N_FFT = 7680, HOP = 1024, DIM_F = 3072, DIM_T = 256, TRIM = N_FFT / 2;
const CHUNK = HOP * (DIM_T - 1); // samples per segment
const GEN = CHUNK - 2 * TRIM; // new samples per segment
const COMPENSATE = 1.021;
const RATE = 44100, RESET_SECONDS = 5;

// Complex FFT of N_FFT = 15 x 512 points (one Cooley-Tukey step: 15 FFTs of 512, twiddles, 512 DFTs of 15).
const N1 = 15, N2 = 512;
const cos512 = new Float64Array(N2 / 2), sin512 = new Float64Array(N2 / 2), rev = new Uint16Array(N2);
for (let i = 0; i < N2 / 2; i++) (cos512[i] = Math.cos((2 * Math.PI * i) / N2)), (sin512[i] = Math.sin((2 * Math.PI * i) / N2));
for (let i = 0; i < N2; i++) rev[i] = parseInt(i.toString(2).padStart(9, '0').split('').reverse().join(''), 2);
const cosN = new Float64Array(N_FFT), sinN = new Float64Array(N_FFT);
for (let i = 0; i < N_FFT; i++) (cosN[i] = Math.cos((2 * Math.PI * i) / N_FFT)), (sinN[i] = Math.sin((2 * Math.PI * i) / N_FFT));
const yr = new Float64Array(N_FFT), yi = new Float64Array(N_FFT);

// In place, radix 2, on yr/yi[off .. off+512). sign -1 forward, +1 inverse.
function fft512(off, sign) {
  for (let i = 0; i < N2; i++) {
    const j = rev[i];
    if (j > i) {
      let t = yr[off + i]; yr[off + i] = yr[off + j]; yr[off + j] = t;
      t = yi[off + i]; yi[off + i] = yi[off + j]; yi[off + j] = t;
    }
  }
  for (let size = 2; size <= N2; size <<= 1) {
    const half = size >> 1, step = N2 / size;
    for (let s = 0; s < N2; s += size) {
      for (let k = 0; k < half; k++) {
        const c = cos512[k * step], d = sign * sin512[k * step];
        const a = off + s + k, b = a + half;
        const tr = yr[b] * c - yi[b] * d, ti = yr[b] * d + yi[b] * c;
        yr[b] = yr[a] - tr; yi[b] = yi[a] - ti;
        yr[a] += tr; yi[a] += ti;
      }
    }
  }
}

// x (re, im) -> X (re, im), N_FFT points, unscaled. sign -1 forward, +1 inverse.
function fft(xr, xi, Xr, Xi, sign) {
  for (let n1 = 0; n1 < N1; n1++) {
    const off = n1 * N2;
    for (let n2 = 0; n2 < N2; n2++) (yr[off + n2] = xr[n1 + N1 * n2]), (yi[off + n2] = xi[n1 + N1 * n2]);
    fft512(off, sign);
    for (let k2 = 1; k2 < N2; k2++) {
      const w = (n1 * k2) % N_FFT, c = cosN[w], d = sign * sinN[w];
      const r = yr[off + k2], i = yi[off + k2];
      yr[off + k2] = r * c - i * d; yi[off + k2] = r * d + i * c;
    }
  }
  for (let k2 = 0; k2 < N2; k2++) {
    for (let k1 = 0; k1 < N1; k1++) {
      let sr = 0, si = 0;
      for (let n1 = 0; n1 < N1; n1++) {
        const w = ((n1 * k1) % N1) * N2, c = cosN[w], d = sign * sinN[w]; // W_15 = W_7680^512
        const r = yr[n1 * N2 + k2], i = yi[n1 * N2 + k2];
        sr += r * c - i * d; si += r * d + i * c;
      }
      Xr[k2 + N2 * k1] = sr; Xi[k2 + N2 * k1] = si;
    }
  }
}

const win = new Float64Array(N_FFT); // periodic Hann, as torch.hann_window
for (let i = 0; i < N_FFT; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT);
const env = new Float64Array(CHUNK + N_FFT); // overlap-added window squared, to undo in the inverse STFT
for (let t = 0; t < DIM_T; t++) for (let i = 0; i < N_FFT; i++) env[t * HOP + i] += win[i] * win[i];

const fr = new Float64Array(N_FFT), fi = new Float64Array(N_FFT), Fr = new Float64Array(N_FFT), Fi = new Float64Array(N_FFT);
const padded = [new Float64Array(CHUNK + N_FFT), new Float64Array(CHUNK + N_FFT)];

// Segment (two channels of CHUNK samples) -> model input [1, 4, DIM_F, DIM_T]: left re/im, right re/im.
// Both channels in one complex FFT (left + i*right), split by symmetry. torch.stft's center=True pads by
// reflection.
function stft(ch, spec) {
  for (let c = 0; c < 2; c++) {
    const x = ch[c], p = padded[c];
    for (let j = 0; j < TRIM; j++) (p[j] = x[TRIM - j]), (p[TRIM + CHUNK + j] = x[CHUNK - 2 - j]);
    p.set(x, TRIM);
  }
  for (let t = 0; t < DIM_T; t++) {
    const o = t * HOP;
    for (let i = 0; i < N_FFT; i++) (fr[i] = padded[0][o + i] * win[i]), (fi[i] = padded[1][o + i] * win[i]);
    fft(fr, fi, Fr, Fi, -1);
    for (let k = 0; k < DIM_F; k++) {
      const m = k ? N_FFT - k : 0;
      const at = k * DIM_T + t, plane = DIM_F * DIM_T;
      spec[at] = (Fr[k] + Fr[m]) / 2; // left
      spec[plane + at] = (Fi[k] - Fi[m]) / 2;
      spec[2 * plane + at] = (Fi[k] + Fi[m]) / 2; // right
      spec[3 * plane + at] = (Fr[m] - Fr[k]) / 2;
    }
  }
}

const sum = [new Float64Array(CHUNK + N_FFT), new Float64Array(CHUNK + N_FFT)];

// Model output -> two channels of CHUNK samples (torch.istft: inverse FFT, window, overlap-add, / env).
function istft(spec, out) {
  sum[0].fill(0);
  sum[1].fill(0);
  const plane = DIM_F * DIM_T;
  for (let t = 0; t < DIM_T; t++) {
    fr.fill(0);
    fi.fill(0);
    // Z = L + i*R from both halves of each channel's Hermitian spectrum; bins from DIM_F up are zero.
    for (let k = 0; k < DIM_F; k++) {
      const at = k * DIM_T + t;
      const lr = spec[at], rr = spec[2 * plane + at];
      const li = k ? spec[plane + at] : 0, ri = k ? spec[3 * plane + at] : 0; // the inverse real FFT drops DC's imaginary part
      fr[k] = lr - ri; fi[k] = li + rr;
      if (k) (fr[N_FFT - k] = lr + ri), (fi[N_FFT - k] = rr - li);
    }
    fft(fr, fi, Fr, Fi, 1);
    const o = t * HOP;
    for (let i = 0; i < N_FFT; i++) (sum[0][o + i] += (Fr[i] / N_FFT) * win[i]), (sum[1][o + i] += (Fi[i] / N_FFT) * win[i]);
  }
  for (let c = 0; c < 2; c++) for (let i = 0; i < CHUNK; i++) out[c][i] = sum[c][TRIM + i] / env[TRIM + i];
}

async function main() {
  const [model, input, output, reset] = process.argv.slice(2);
  const total = fs.statSync(input).size / 8; // stereo float32 frames
  const fin = fs.openSync(input, 'r');
  const fout = fs.openSync(output, 'w');
  const raw = Buffer.alloc(CHUNK * 8);
  const ch = [new Float64Array(CHUNK), new Float64Array(CHUNK)];
  const res = [new Float64Array(CHUNK), new Float64Array(CHUNK)];
  const spec = new Float32Array(4 * DIM_F * DIM_T);
  const outBuf = Buffer.alloc(GEN * 8);
  let session = null, loadedAt = 0;
  for (let start = 0; start < total; start += GEN) {
    // The segment covers [start - TRIM, start - TRIM + CHUNK); outside the audio it is silence.
    const from = start - TRIM, first = Math.max(0, from), last = Math.min(total, from + CHUNK);
    raw.fill(0);
    fs.readSync(fin, raw, (first - from) * 8, (last - first) * 8, first * 8);
    for (let i = 0; i < CHUNK; i++) (ch[0][i] = raw.readFloatLE(i * 8)), (ch[1][i] = raw.readFloatLE(i * 8 + 4));
    stft(ch, spec);
    if (session && reset === '1' && start - loadedAt >= RESET_SECONDS * RATE) {
      await session.release();
      session = null;
    }
    if (!session) (session = await ort.InferenceSession.create(model)), (loadedAt = start);
    const { output: pred } = await session.run({ input: new ort.Tensor('float32', spec, [1, 4, DIM_F, DIM_T]) });
    istft(pred.data, res);
    const n = Math.min(GEN, total - start);
    for (let i = 0; i < n; i++) {
      outBuf.writeFloatLE(Math.max(-1, Math.min(1, res[0][TRIM + i] * COMPENSATE)), i * 8);
      outBuf.writeFloatLE(Math.max(-1, Math.min(1, res[1][TRIM + i] * COMPENSATE)), i * 8 + 4);
    }
    fs.writeSync(fout, outBuf, 0, n * 8);
    process.stdout.write(`P|${Math.min(1, (start + n) / total)}\n`);
  }
  fs.closeSync(fin);
  fs.closeSync(fout);
  await session?.release();
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exit(1);
});
