// Checks a picked custom sound (type, size; the renderer checks the 10 s length) and returns the
// name it is stored under: "<kind>-<original name>". Shared by main/sound.js and the Android host.
const AUDIO = /\.(mp3|wav|ogg|m4a)$/i;
const MAX_BYTES = 5 * 1024 * 1024;

function customName(kind, name, size) {
  if (!['done', 'error'].includes(kind) || !AUDIO.test(name)) throw new Error('Choose an MP3, WAV, OGG or M4A file.');
  if (size > MAX_BYTES) throw new Error('The file is larger than 5 MB.');
  return `${kind}-${name.split(/[/\\]/).pop().replace(/[^\w .()-]/g, '_').slice(-80)}`;
}

module.exports = { AUDIO, customName };
