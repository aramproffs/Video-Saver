const { powerSaveBlocker } = require('electron');
const { execFile } = require('child_process');
const activity = require('./activity');
const settings = require('./settings');
const appWindow = require('./app-window');

// The computer stays awake while a download runs (not while it is paused); its screen may still turn off.
let blocker = null;
activity.on('count', (n) => {
  if (n && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  if (n || blocker === null) return;
  powerSaveBlocker.stop(blocker);
  blocker = null;
});

// "When everything is finished" (renderer/components/when-done.js): the system's own tools for each. Windows: the
// shutdown does not force programs with unsaved work to close. A PC that cannot sleep the usual way (Modern Standby)
// does so once its screen is turned off.
const SLEEP = `Add-Type -AssemblyName System.Windows.Forms
if (-not [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)) {
  $screen = Add-Type -PassThru -Name Screen -Namespace MediaSaver -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr w, uint m, IntPtr p, IntPtr l);'
  if (-not $screen::PostMessage([IntPtr]0xffff, 0x0112, [IntPtr]0xf170, [IntPtr]2)) { exit 1 }
}`;
const COMMANDS = {
  win32: { sleep: ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SLEEP]], shutdown: ['shutdown.exe', ['/s', '/t', '0']] },
  darwin: { sleep: ['pmset', ['sleepnow']], shutdown: ['osascript', ['-e', 'tell application "System Events" to shut down']] },
  linux: { sleep: ['systemctl', ['suspend']], shutdown: ['systemctl', ['poweroff']] },
};
const run = ([program, args]) => new Promise((resolve) => execFile(program, args, { windowsHide: true }, (e) => resolve(!e)));

let plan = null; // { timer, now(), cancel() } while the minute runs

// Shows the window (its question has a Cancel) and does it after `ms`. Resolves true once done, false when the system
// refused, null when it was canceled or a download runs again. The time is kept here: a hidden page's own timers lag.
function start(kind, ms = 60000) {
  cancel();
  const command = COMMANDS[process.platform]?.[kind];
  if (!command) return Promise.resolve(false);
  appWindow.show();
  return new Promise((resolve) => {
    const end = (value) => {
      clearTimeout(plan.timer);
      plan = null;
      resolve(value);
    };
    const now = () => {
      if (activity.count()) return end(null);
      settings.flush();
      end(run(command));
    };
    plan = { timer: setTimeout(now, ms), now, cancel: () => end(null) };
  });
}
const now = () => plan?.now();
const cancel = () => plan?.cancel();

module.exports = { start, now, cancel };
