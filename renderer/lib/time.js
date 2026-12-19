// 75 -> "1:15", 3725 -> "1:02:05"
export function formatDuration(s) {
  const t = Math.round(s);
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

// "1:15", "0:5" (5 s), "1:02:05" or plain seconds ("90", "12.5") -> seconds; anything else -> null
export function parseTime(text) {
  if (/^\d+(\.\d+)?$/.test(text.trim())) return Number(text.trim());
  const m = text.trim().match(/^(?:(\d+):)?(\d+):([0-5]?\d)$/);
  if (!m) return null;
  const [, h = 0, mm, ss] = m;
  if (m[1] !== undefined && +mm > 59) return null;
  return +h * 3600 + +mm * 60 + +ss;
}
