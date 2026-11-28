// Node "path" (POSIX) for the shared code in the WebView: Android paths use "/".
export const sep = '/';
export const basename = (p, ext) => {
  const b = String(p).split('/').pop();
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const dirname = (p) => String(p).split('/').slice(0, -1).join('/') || '/';
export const extname = (p) => {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i) : '';
};
export const join = (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');
export default { sep, basename, dirname, extname, join };
