// Checks WCAG contrast of the theme token pairs in renderer/styles/tokens.css.
// Exits 1 when a pair is below its target. Run: node scripts/check-contrast.js
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'styles', 'tokens.css'), 'utf8');
const themes = {};
for (const [, selector, body] of css.matchAll(/([^{}]*data-theme="[^"]+"[^{}]*)\{([^}]*)\}/g)) {
  const name = selector.match(/data-theme="([^"]+)"/)[1];
  themes[name] = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)]
    .map(([, k, l, c, h]) => [k, [+l, +c, +h]]));
}

function luminance([L, C, H]) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
const ratio = (x, y) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

const grounds = ['bg', 'surface', 'raised', 'input-bg', 'fill'];
const pairs = [];
const add = (fgs, bgs, min) => fgs.forEach((f) => bgs.forEach((b) => pairs.push([f, b, min])));
add(['text', 'text-secondary', 'text-muted'], [...grounds, 'fill-hover'], 4.5); // body, muted, placeholder
add(['danger', 'success', 'warning', 'info'], grounds, 4.5);
['danger', 'success', 'warning', 'info'].forEach((s) => add([s], [`${s}-subtle`], 4.5));
add(['text', 'accent'], ['accent-subtle'], 4.5);
add(['accent'], ['raised'], 4.5); // link text (Settings > About)
add(['on-accent'], ['accent', 'accent-hover', 'accent-active'], 4.5);
add(['on-danger'], ['danger-fill', 'danger-fill-hover', 'danger-fill-active'], 4.5); // danger buttons
add(['text'], ['selection'], 4.5);
add(['border-strong', 'focus', 'accent'], ['bg', 'surface', 'raised', 'input-bg'], 3); // UI borders, icons, bar
add(['scrollbar'], ['bg', 'surface'], 3);

let failed = 0;
for (const [name, t] of Object.entries(themes)) {
  for (const [f, b, min] of pairs) {
    if (!t[f] || !t[b]) { console.log(`${name}: missing --${t[f] ? b : f}`); failed++; continue; }
    const r = ratio(t[f], t[b]);
    if (r < min) { console.log(`FAIL ${name}: --${f} on --${b} = ${r.toFixed(2)} (needs ${min})`); failed++; }
  }
  console.log(`${name}: ${pairs.length} pairs checked`);
}
if (failed) { console.log(`${failed} failing pair(s)`); process.exit(1); }
console.log('All pairs pass.');
