// 1536 -> "2 KB", 55_300_000 -> "52.7 MB". rough (estimates): no decimal from 10 up, "275 MB" not "275.0 MB".
export function formatBytes(n, rough = false) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) (n /= 1024), i++;
  return `${n.toFixed(i > 1 && !(rough && n >= 10) ? 1 : 0)} ${units[i]}`;
}
