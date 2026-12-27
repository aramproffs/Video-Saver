// Settings > General > One click from your browser: a bookmark that opens the page one is on in Media Saver, as a
// media-saver: link. Windows gives those to the app once the bookmark was copied (a Mac from the start: package.json).
const { app } = require('electron');

const SCHEME = 'media-saver';
// void: a bookmark that has a result would replace the page with it.
const BOOKMARK = `javascript:void(location.href='${SCHEME}://open?url='+encodeURIComponent(location.href))`;

// The page's address in such a link, '' for anything else: any page may hold one, so only a web address gets in, which then
// loads as a pasted one does.
function pageOf(link) {
  if (typeof link !== 'string' || !link.toLowerCase().startsWith(`${SCHEME}:`)) return '';
  try {
    const url = new URL(new URL(link).searchParams.get('url'));
    return /^https?:$/.test(url.protocol) && url.href.length < 4000 ? url.href : '';
  } catch {
    return '';
  }
}

const asked = (argv) => argv.map(pageOf).find(Boolean) || '';
const register = () => app.isPackaged && app.setAsDefaultProtocolClient(SCHEME); // in development the program is Electron itself

module.exports = { BOOKMARK, pageOf, asked, register };
