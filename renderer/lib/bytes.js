// 1536 -> "2 KB", 55_300_000 -> "52.7 MB". rough (estimates): no decimal from 10 up, "275 MB" not "275.0 MB".
export function formatBytes(n, rough = false) {
  const units = ['B', 'KB', 'MB', 'GB'];
  const digits = (v, u) => (u > 1 && !(rough && v >= 10) ? 1 : 0);
  let i = 0;
  // Also up a unit when rounding would show 1024 ("1.0 MB", not "1024 KB").
  while (i < units.length - 1 && (n >= 1024 || +n.toFixed(digits(n, i)) >= 1024)) (n /= 1024), i++;
  return `${n.toFixed(digits(n, i))} ${units[i]}`;
}
