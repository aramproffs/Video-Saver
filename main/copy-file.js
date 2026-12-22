const { clipboard, ClipboardItem } = require('electron');
const { execFile } = require('child_process');
const { pathToFileURL } = require('url');

// Puts a file itself on the clipboard (not its name), to paste in a folder or a chat. Electron's clipboard has no
// type for files, so the system's own tool does it. Resolves false when it could not.
const run = (program, args, env) => new Promise((resolve) => execFile(program, args, { windowsHide: true, timeout: 15000, env: { ...process.env, ...env } }, (e) => resolve(!e)));

function copyFile(file) {
  // The path goes in a variable or an argument, never into the command's text.
  if (process.platform === 'win32') return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:MEDIA_SAVER_FILE -ErrorAction Stop'], { MEDIA_SAVER_FILE: file });
  if (process.platform === 'darwin') return run('osascript', ['-e', 'on run argv', '-e', 'set the clipboard to (POSIX file (item 1 of argv))', '-e', 'end run', file]);
  // Linux: the format its file managers read.
  const item = async () => clipboard.write([new ClipboardItem({ 'electron application/osclipboard;format="x-special/gnome-copied-files"': new Blob([`copy\n${pathToFileURL(file).href}`]) })]);
  return item().then(() => true, () => false);
}

module.exports = { copyFile };
