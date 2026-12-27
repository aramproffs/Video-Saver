const { spawn, execFile } = require('child_process');
const bin = require('./binaries');
const { engineError } = require('./errors');
const cookies = require('./cookies');

const posix = process.platform !== 'win32';

// Electron's own binary doubles as the Node runtime yt-dlp needs for YouTube's JS challenges.
// --ignore-config: the user's own yt-dlp settings on this computer are for their yt-dlp, not for this app.
const baseArgs = () => ['--ignore-config', '--no-playlist', '--no-warnings', '--encoding', 'utf-8', '--ffmpeg-location', bin.ffmpeg, '--js-runtimes', `node:${process.execPath}`];

// yt-dlp fills in what looks like a variable in a folder's name ("$$", "%TEMP%", "$HOME"), and saves elsewhere: such a folder
// goes to it in a variable, which it fills in once.
function folderOf(args) {
  const at = args.indexOf('-P') + 1;
  return at && /[$%]/.test(args[at]) ? { args: args.with(at, '$MEDIA_SAVER_FOLDER'), env: { MEDIA_SAVER_FOLDER: args[at] } } : { args, env: {} };
}

function cancelError() {
  return Object.assign(new Error('Download canceled.'), { cancelled: true });
}

// Kill the whole tree so a running ffmpeg merge stops too.
function kill(child) {
  if (posix) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {} // already exited
  } else execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
}

function streamLines(stream, onLine) {
  let buf = '';
  stream.on('data', (d) => {
    const lines = (buf + d).split(/\r\n|\n|\r(?!$)/); // ffmpeg ends its progress lines with "\r" alone (a clip)
    buf = lines.pop();
    lines.forEach(onLine);
  });
}

// Runs yt-dlp. With onLine, stdout is streamed line by line; otherwise it is collected and resolved.
function run(args, onLine) {
  let child;
  let cancelled = false;

  const promise = Promise.all([bin.prepare(), bin.idle()]).then(
    () =>
      new Promise((resolve, reject) => {
        if (cancelled) return reject(cancelError());
        const jar = cookies.forRun(); // sign-in cookies ride along when some are saved
        const temp = bin.ownTemp();
        const folder = folderOf(args);
        child = bin.running(
          spawn(bin.ytdlp, [...baseArgs(), ...jar.args, ...folder.args], {
            windowsHide: true,
            detached: posix,
            env: { ...temp.env, ...folder.env, ELECTRON_RUN_AS_NODE: '1' },
          })
        );
        let out = '';
        let err = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        // --print implies quiet mode, which moves progress lines to stderr, so stream both.
        if (onLine) [child.stdout, child.stderr].forEach((s) => streamLines(s, onLine));
        else child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (err += d));
        child.on('error', (e) => (jar.done(), temp.done(), reject(new Error(e.code !== 'ENOENT' ? e.message : bin.noSpace() ? 'There is not enough disk space for the download engine. Free some space and try again.' : 'yt-dlp is missing. Reinstall the app.'))));
        child.on('close', (code) => {
          jar.done();
          temp.done();
          if (cancelled) reject(cancelError());
          else if (code === 0) resolve(out);
          else reject(engineError(err));
        });
      })
  );

  const cancel = () => {
    cancelled = true;
    if (child && child.exitCode === null) kill(child);
  };
  return { promise, cancel };
}

module.exports = { run };
