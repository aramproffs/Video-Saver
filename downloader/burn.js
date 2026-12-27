// More options > Download subtitles > In the video: subtitles drawn into the video by ffmpeg's libass, looking as the
// form's preview shows them (renderer/lib/sub-look.js has the same numbers).
// look: { x: the middle of their box, y: its lower edge (its upper one while that is in the upper half), width: how wide it
// may get, all as fractions of the picture; size: the letters, in percent of the picture's shorter side; color: "#ffffff";
// back: 'outline' | 'box' | 'none'; edge: the outline's color; thick: how thick it is, in percent of the letters' size; bold }.
const { cuesOf } = require('./cues');

const LOOK = { x: 0.5, y: 0.94, width: 0.8, size: 5.5, color: '#ffffff', back: 'outline', edge: '#101010', thick: 7, bold: true };
// A font every system has, with Arabic, Hebrew and Cyrillic letters or a system font that stands in for them. ASS measures a
// font from its highest to its lowest point, a page by its letters' size: tall is the one by the other.
const FONT = process.platform === 'android' ? { name: 'Roboto', tall: 1.172 } : { name: 'Arial', tall: 1.117 };

const between = (v, low, high, or) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : or);
const hex = (v, or) => (/^#[0-9a-f]{6}$/i.test(v) ? v : or);
const assColor = (v) => v.match(/[0-9a-f]{2}/gi).reverse().join(''); // blue, green, red
function lookOf(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    x: between(s.x, 0, 1, LOOK.x), y: between(s.y, 0, 1, LOOK.y), width: between(s.width, 0.1, 1, LOOK.width), size: between(s.size, 2, 20, LOOK.size),
    color: hex(s.color, LOOK.color), edge: hex(s.edge, LOOK.edge), thick: between(s.thick, 0, 20, LOOK.thick), back: ['outline', 'box', 'none'].includes(s.back) ? s.back : LOOK.back, bold: typeof s.bold === 'boolean' ? s.bold : LOOK.bold,
  };
}

const clock = (s) => {
  const c = Math.max(0, Math.round(s * 100));
  const two = (n) => String(n).padStart(2, '0');
  return `${Math.floor(c / 360000)}:${two(Math.floor(c / 6000) % 60)}:${two(Math.floor(c / 100) % 60)}.${two(c % 100)}`;
};
// Its signs for a line break and markup, as plain text.
const plain = (t) => t.replace(/\\/g, '\\\u2060').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/\n/g, '\\N');

// The subtitles as an .ass file for a picture of width x height that starts at `from` seconds of the video and ends at `to`
// (a clip); '' when nothing is said there.
function assOf(srt, look, { width, height, from = 0, to = Infinity }) {
  const cues = cuesOf(srt).filter((c) => c.end > from && c.start < to);
  if (!cues.length) return '';
  const { x, y, width: wide, size, color, back, edge, thick, bold } = lookOf(look);
  const em = (Math.min(width, height) * size) / 100;
  const px = (v) => String(Math.max(0, Math.round(v)));
  const n = (v) => String(Math.round(v * 100) / 100);
  const top = y <= 0.5;
  // A box behind them is one for all of their lines (BorderStyle 4), its margin ASS's shadow.
  const [style, outline, shadow] = { outline: [1, (em * thick) / 100, em * 0.03], box: [4, 0, em * 0.3], none: [1, 0, 0] }[back];
  const values = [
    'Default', FONT.name, n(em * FONT.tall), `&H00${assColor(color)}`, `&H00${assColor(color)}`, `&H00${assColor(edge)}`, back === 'box' ? '&H50101010' : '&H70101010', bold ? -1 : 0, 0, 0, 0, 100, 100, 0, 0,
    style, n(outline), n(shadow), top ? 8 : 2, px((x - wide / 2) * width), px((1 - x - wide / 2) * width), px((top ? y : 1 - y) * height), -1, // -1: right to left where the words are
  ];
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: ${values.join(',')}`, '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...cues.map((c) => `Dialogue: 0,${clock(c.start - from)},${clock(Math.min(c.end, to) - from)},Default,,0,0,0,,${plain(c.text)}`), '',
  ].join('\n');
}

// ffmpeg's filter for it: the path once escaped as an option's value and once more for the list of filters.
const burnFilter = (file) => `ass=filename=${file.replace(/\\/g, '/').replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&')}`;

module.exports = { LOOK, FONT, lookOf, assOf, burnFilter };
