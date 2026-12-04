// The "select by number" box of playlists and slideshows: "10" means the first 10, "4-7" items 4 to 7;
// ranges and single items combine with commas ("1-3, 8, 10-12"). Numbers start at 1.
// Returns [[from, to], ...], or null when the text cannot be read.
export function parseRange(text) {
  const t = text.trim();
  if (/^\d+$/.test(t)) return [[1, +t]];
  const ranges = [];
  for (const part of t.split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    const [from, to] = m ? [+m[1], +(m[2] ?? m[1])] : [];
    if (!m || from < 1 || to < from) return null;
    ranges.push([from, to]);
  }
  return ranges;
}

export const inRange = (ranges, n) => ranges.some(([from, to]) => n >= from && n <= to);

export const RANGE_ERROR = 'Type a number (10) or a range (4-7).';
