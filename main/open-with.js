// "Open with…" in Recent downloads: Windows' own list of programs, or a Mac's Applications folder.
const { dialog } = require('electron');
const { spawn, execFile } = require('child_process');

// Resolves '' or what went wrong.
async function openWith(file, window) {
  if (process.platform === 'win32') {
    // Everything after the name is the path, spaces and all, without quotes.
    spawn('rundll32.exe', [`shell32.dll,OpenAs_RunDLL ${file}`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    return '';
  }
  const r = await dialog.showOpenDialog(window, { title: 'Open with', buttonLabel: 'Open', defaultPath: '/Applications', properties: ['openFile'], filters: [{ name: 'Applications', extensions: ['app'] }] });
  if (r.canceled || !r.filePaths[0]) return '';
  return new Promise((resolve) => execFile('open', ['-a', r.filePaths[0], file], (e) => resolve(e ? 'This program could not open the file.' : '')));
}

module.exports = { openWith };
