// Small files next to a download (subtitles.js reads the subtitles yt-dlp wrote). Android swaps in mobile/web/text-file.js.
const fs = require('fs');

const read = (file) => fs.promises.readFile(file, 'utf8');
const write = (file, text) => fs.promises.writeFile(file, text);
const remove = (file) => fs.promises.rm(file, { force: true }).catch(() => {}); // locked: it stays
const readData = async (file, type) => `data:${type};base64,${(await fs.promises.readFile(file)).toString('base64')}`;

module.exports = { read, write, remove, readData };
