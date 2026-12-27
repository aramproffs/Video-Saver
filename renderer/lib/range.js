// The "select by number" box of playlists and slideshows: "10" means the first 10, "4-7" items 4 to 7;
// ranges and single items combine with commas ("1-3, 8, 10-12"). Numbers start at 1.
// Returns [[from, to], ...], or null when the text cannot be read.
export function parseRange(text) {
  const t = text.trim();
  if (/^\d+$/.test(t)) return +t >= 1 ? [[1, +t]] : null; // "0" selects nothing: an error, not a silent unselect
  const ranges = [];
  for (const part of t.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const [from, to] = m ? [+m[1], +(m[2] ?? m[1])] : [];
    if (!m || from < 1 || to < from) return null;
    ranges.push([from, to]);
  }
  return ranges;
}

// Those numbers as the box takes them: [1, 2, 3, 8] is "1-3, 8-8" (a lone "8" would mean the first 8).
export function rangeText(numbers) {
  const parts = [];
  for (const n of numbers) {
    const last = parts.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else parts.push([n, n]);
  }
  return parts.map((p) => p.join('-')).join(', ');
}

export const inRange = (ranges, n) => ranges.some(([from, to]) => n >= from && n <= to);

export const RANGE_ERROR = 'Type a number (10) or a range (4-7).';

// "Seconds for specific slides": "3-7 4s" shows slides 3 to 7 for 4 seconds each, "9 2.5s" slide 9;
// combined with commas ("1 5s, 3-7 4s"). The "s" is optional. Returns [[from, to, seconds], ...]
// (seconds to a tenth), or null when the text cannot be read.
export function parseSlideTimes(text) {
  const times = [];
  for (const part of text.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?(?:\s*[:=]\s*|\s+)(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?$/i);
    const [from, to] = m ? [+m[1], +(m[2] ?? m[1])] : [];
    if (!m || from < 1 || to < from) return null;
    times.push([from, to, Math.round(m[3] * 10) / 10]);
  }
  return times;
}

export const SLIDE_TIMES_ERROR = 'Type slides and seconds, like 3-7 4s.';
