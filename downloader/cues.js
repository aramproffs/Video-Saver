// What an .srt says and when: for subtitles in the picture (burn.js), "Find what is said" (words.js), Audio > Plain text
// (subtitle-files.js) and the player.

const seconds = (t) => t.split(':').reduce((n, x) => n * 60 + Number(x.replace(',', '.')), 0);

// The signs ffmpeg leaves as codes when it makes an .srt: "\h" for a space that keeps words together, and some of HTML's. words:
// also those that could be markup in a file ("&lt;").
const NAMED = { nbsp: '\u00a0', quot: '"', apos: "'" };
const MORE = { lt: '<', gt: '>', amp: '&' };
const signs = (text, words = false) =>
  text.replace(/\\h/g, NAMED.nbsp).replace(/&(?:([a-z]+)|#(\d{1,7})|#x([0-9a-f]{1,6}));/gi, (all, name, n, hex) => {
    if (name) return NAMED[name.toLowerCase()] ?? (words && MORE[name.toLowerCase()] ? MORE[name.toLowerCase()] : all);
    const code = n ? Number(n) : parseInt(hex, 16);
    const sign = code > 31 && code < 0x110000 ? String.fromCodePoint(code) : '';
    return sign && (words || !/[<>&]/.test(sign)) ? sign : all;
  });
// Markup, not words between < and > ("I <3 you > me"): the tags of subtitles, times inside a line, and ASS's own.
const MARKUP = /<\/?(?:(?:[biusc]|ruby|rt|br)(?:\.[^<>]*)?\s*\/?|(?:font|v|lang)(?:[\s.][^<>]*)?)>|<\d+:[\d:.]+>|\{\\[^}]*\}/gi;

// Its blocks with their rows as they are. A block ends where the next one's times follow, not at an empty line of its own
// (YouTube's automatic captions begin with one after each pause).
function rowsOf(srt) {
  const blocks = [];
  for (const block of srt.replace(/\r/g, '').split(/\n\s*\n(?=(?:[^\n]*\n)?[^\n]*-->)/)) {
    const rows = block.split('\n');
    const at = rows.findIndex((r) => r.includes('-->'));
    if (at < 0) continue;
    const [from, to] = rows[at].split('-->').map((t) => seconds(t.trim().split(' ')[0]));
    if (from >= 0 && to >= 0) blocks.push({ from, to, rows: rows.slice(at + 1) });
  }
  return blocks;
}

// Its blocks as they are written: [{ from, to, lines }], without markup; those without words left out.
const blocksOf = (srt) =>
  rowsOf(srt)
    .map(({ from, to, rows }) => ({ from, to, lines: rows.map((r) => signs(r.replace(MARKUP, ''), true).replace(/\s+/g, ' ').trim()).filter(Boolean) }))
    .filter((b) => b.lines.length);

// An .srt of the part from one second to another, its times counted from there; '' when nothing is said in it. What is being said
// where the part begins or ends is in it, as long as the part lasts.
const clock = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
const cutSrt = (srt, start, end) =>
  rowsOf(srt)
    .filter((b) => b.to > start && b.from < end)
    .map(({ from, to, rows }, i) => `${i + 1}\n${clock(Math.max(from, start) - start)} --> ${clock(Math.min(to, end) - start)}\n${rows.join('\n').trimEnd()}\n`)
    .join('\n');

// Whether each block shows the line before once more, over a new one (not only somebody who says "No." three times).
function rolling(blocks) {
  const again = blocks.filter((b, i) => i && b.lines[0] === blocks[i - 1].lines.at(-1));
  return blocks.length > 4 && again.length > blocks.length * 0.3 && again.some((b) => b.lines.length > 1);
}

// What is said, one after another: [{ start, end, text }] in seconds. YouTube's automatic captions roll: each block shows
// the line before once more over the new one, which alone is taken, until the next one comes. A block's own line breaks
// are dropped (it is broken again where it is shown), but for two people talking ("- Hi" / "- Hello").
function cuesOf(srt) {
  const blocks = blocksOf(srt);
  const rolls = rolling(blocks);
  const cues = [];
  let before = [];
  for (const { from, to, lines } of blocks) {
    const fresh = rolls ? lines.filter((l) => !before.includes(l)) : lines;
    before = lines;
    const last = cues.at(-1);
    if (rolls && last) last.end = fresh.length ? Math.min(Math.max(last.end, from - 0.2), from) : Math.max(last.end, to);
    if (!fresh.length || to <= from) continue;
    const text = fresh.reduce((all, l) => `${all}${/^[-–‐]/.test(l) ? '\n' : ' '}${l}`);
    cues.push({ start: from, end: to, text });
  }
  return cues;
}

module.exports = { blocksOf, cuesOf, cutSrt, rolling, signs };
