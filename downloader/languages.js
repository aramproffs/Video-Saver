// A video's spoken languages (YouTube's dubbed sound): the separate sounds yt-dlp lists, each with its language.

const names = new Intl.DisplayNames(['en'], { type: 'language' });
const nameOf = (code) => {
  try {
    return names.of(code) || code;
  } catch {
    return code;
  }
};

// [{ code, label }], the original first, which is what a download takes by itself; [] when there is only one.
function languagesOf(raw) {
  const by = new Map(); // language -> its highest preference (yt-dlp gives the original the highest)
  for (const f of raw.formats || []) {
    if (f.vcodec !== 'none' || f.acodec === 'none' || !/^[\w-]{2,20}$/.test(f.language || '')) continue;
    by.set(f.language, Math.max(by.get(f.language) ?? -99, f.language_preference ?? -99));
  }
  if (by.size < 2) return [];
  const top = Math.max(...by.values());
  const [first, ...others] = [...by].filter(([, p]) => p === top).map(([code]) => code);
  const original = others.length ? '' : first; // several alike: the site does not say which one it is
  return [...by.keys()]
    .map((code) => ({ code, label: `${nameOf(code)}${code === original ? ' (original)' : ''}`, original: code === original }))
    .sort((a, b) => b.original - a.original || a.label.localeCompare(b.label));
}

// The same choice of picture with the sound in that language (a picture without its own sound), else as it was.
const inLanguage = (selector, code) => {
  const own = selector.split('/').filter((s) => s.includes('+ba')).map((s) => s.replace(/bv\*/g, 'bv').replace('+ba', `+ba[language=${code}]`));
  return [...own, selector].join('/');
};

module.exports = { languagesOf, inLanguage };
