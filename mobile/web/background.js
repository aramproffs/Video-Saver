// Android background downloads: the ongoing notification (DownloadService), its Pause/Cancel buttons,
// the notification permission (asked once, with a short explanation) and the Settings button for
// battery optimization. Android-only UI is added here, so the shared renderer/index.html stays as is.
import { VideoEngine } from './engine.js';
import { formatBytes } from '../../renderer/lib/bytes.js';
import { NO_PAUSE } from '../../renderer/lib/stages.js';
import prefs from '../../main/prefs.js';

const $ = (id) => document.getElementById(id);
let title = 'Downloading';
let last = 0;
let shown = false; // the ongoing notification is up

// Notification buttons press the same buttons as the in-app progress block. One button there is Pause and Resume: a
// second tap on Pause, before the notification shows Resume, must not resume.
VideoEngine.addListener('action', ({ action }) => {
  const button = $(action === 'cancel' ? 'cancel' : 'pause');
  if (button && (action === 'cancel' || button.textContent.toLowerCase() === action)) button.click();
});

// With "Show a notification" off (Settings) there is no ongoing notification either (prefsChanged hides one that is
// up); turned on during a download, it comes back at the next progress update.
function status(s) {
  const on = s.active && prefs.get().notifications;
  if (!on && !shown) return;
  shown = on;
  VideoEngine.status(on ? s : { active: false });
}

export function begin(name) {
  title = name || 'Downloading';
  last = 0;
  status({ active: true, title, text: 'Starting', percent: -1 });
}

// Progress events (same shape the renderer gets), sent to the notification at most twice a second. The ffmpeg step
// after the download starts its bar at 0% again, so it is named ("Sharpening, 37%"); the buttons follow the app's
// (renderer/components/progress.js): no Pause during that step, neither button while finishing.
export function progress(p) {
  if (p.paused) return status({ active: true, title, text: 'Paused', percent: 0, paused: true });
  if (!p.stage || (Date.now() - last < 500 && p.percent < 1)) return;
  last = Date.now();
  const busy = p.percent == null || /Starting|Finishing|Waiting|Retrying|Resuming/.test(p.stage);
  const step = NO_PAUSE.test(p.stage) ? p.stage : '';
  // A list: how far all of it is, as in the app (Settings > Accessibility > Progress of the whole list).
  const percent = p.batch?.total > 1 && prefs.get().listProgress ? p.batch.percent : p.percent;
  const parts = [p.batch ? `${p.batch.index + 1} of ${p.batch.total}` : '', busy ? p.stage : step, busy ? '' : `${Math.round(percent * 100)}%`, p.speed ? `${formatBytes(p.speed)}/s` : ''];
  const finishing = p.stage.endsWith('Finishing');
  status({ active: true, title, text: parts.filter(Boolean).join(', '), percent: busy ? -1 : Math.round(percent * 100), pausable: !finishing && !step, cancelable: !finishing });
}

// Done, failed or canceled: the ongoing notification goes away; a paused download keeps it.
export function end(r) {
  if (r.paused) return status({ active: true, title, text: 'Paused', percent: 0, paused: true });
  status({ active: false });
}

// Asked once before the first download (Android 13+), after a short explanation in the app; not while
// "Show a notification" is off.
export async function askNotifications() {
  if (!prefs.get().notifications) return;
  const { notifications } = await VideoEngine.checkPermissions();
  if (notifications === 'granted' || localStorage.getItem('asked-notifications')) return;
  localStorage.setItem('asked-notifications', '1');
  const yes = await explain(
    'Allow notifications?',
    'Media Saver shows download progress in a notification, so downloads keep going when you leave the app or turn off the screen.',
    'Continue'
  );
  if (yes) await VideoEngine.requestPermissions({ permissions: ['notifications'] });
}

// more: nodes shown in a box under the text (an update's "What's new").
export function explain(heading, text, confirm, more = []) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'dialog' });
  dialog.innerHTML = `<h2 class="dialog-title"></h2><p class="hint"></p><div class="dialog-actions"><button class="btn btn-secondary" type="button">Not now</button><button class="btn btn-primary" type="button"></button></div>`;
  dialog.querySelector('h2').textContent = heading;
  dialog.querySelector('p').textContent = text;
  if (more.length) {
    const box = Object.assign(document.createElement('div'), { className: 'update-notes' });
    box.append(...more);
    dialog.querySelector('p').after(box);
  }
  const [no, yes] = dialog.querySelectorAll('button');
  yes.textContent = confirm;
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    const close = (v) => (dialog.close(), dialog.remove(), resolve(v));
    yes.onclick = () => close(true);
    no.onclick = () => close(false);
    dialog.oncancel = (e) => (e.preventDefault(), close(false));
  });
}

// A Settings switch was saved: "Show a notification" turned off hides the ongoing notification at once (also while
// paused), and the Background downloads hint follows it.
let refreshSetting = () => {};
export function prefsChanged() {
  if (shown && !prefs.get().notifications) status({ active: false });
  refreshSetting();
}

// Settings > Notifications > Background downloads: some phones stop long downloads to save battery;
// this asks for an exemption, and for the notification permission when it is off. The hint also shows while
// "Show a notification" is off (no ongoing notification then).
export function addBatterySetting() {
  const box = document.createElement('div');
  box.className = 'field';
  box.innerHTML = '<span class="label">Background downloads</span><p class="hint" id="notify-hint" hidden>Notifications are off, so download progress is not shown and downloads may stop in the background.</p><button class="btn btn-secondary" id="notify-button" type="button" hidden>Turn on notifications</button><p class="hint" id="battery-hint"></p><button class="btn btn-secondary" id="battery-button" type="button">Allow background downloads</button>';
  $('settings-notifications').append(box);
  const refresh = (refreshSetting = async () => {
    const { enabled } = await VideoEngine.notificationStatus();
    $('notify-button').hidden = enabled;
    $('notify-hint').hidden = enabled && prefs.get().notifications;
    const { exempt } = await VideoEngine.batteryStatus();
    $('battery-hint').textContent = exempt
      ? 'Background downloads are allowed.'
      : 'If downloads stop when the screen is off, allow the app to run in the background.';
    $('battery-button').hidden = exempt;
  });
  $('battery-button').addEventListener('click', () => VideoEngine.requestBatteryExemption());
  // Ask again while Android still shows the prompt; after a hard denial only system settings can turn them on.
  $('notify-button').addEventListener('click', async () => {
    const { notifications } = await VideoEngine.checkPermissions();
    if (notifications !== 'granted' && notifications !== 'denied') await VideoEngine.requestPermissions({ permissions: ['notifications'] });
    else VideoEngine.openNotificationSettings();
    refresh();
  });
  $('settings').addEventListener('toggle', (e) => e.newState === 'open' && refresh());
  document.addEventListener('visibilitychange', () => !document.hidden && refresh());
  refresh();
}
