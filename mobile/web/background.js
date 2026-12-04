// Android background downloads: the ongoing notification (DownloadService), its Pause/Cancel buttons,
// the notification permission (asked once, with a short explanation) and the Settings button for
// battery optimization. Android-only UI is added here, so the shared renderer/index.html stays as is.
import { VideoEngine } from './engine.js';
import { formatBytes } from '../../renderer/lib/bytes.js';

const $ = (id) => document.getElementById(id);
let title = 'Downloading';
let last = 0;

// Notification buttons press the same buttons as the in-app progress block (Pause toggles Resume).
VideoEngine.addListener('action', ({ action }) => $(action === 'cancel' ? 'cancel' : 'pause')?.click());

export function begin(name) {
  title = name || 'Downloading';
  last = 0;
  VideoEngine.status({ active: true, title, text: 'Starting', percent: -1 });
}

// Progress events (same shape the renderer gets), sent to the notification at most twice a second.
export function progress(p) {
  if (p.paused) return VideoEngine.status({ active: true, title, text: 'Paused', percent: 0, paused: true });
  if (!p.stage || (Date.now() - last < 500 && p.percent < 1)) return;
  last = Date.now();
  const busy = p.percent == null || /Starting|Finishing|Waiting|Retrying|Resuming/.test(p.stage);
  const parts = [p.batch ? `${p.batch.index + 1} of ${p.batch.total}` : '', busy ? p.stage : `${Math.round(p.percent * 100)}%`, p.speed ? `${formatBytes(p.speed)}/s` : ''];
  VideoEngine.status({ active: true, title, text: parts.filter(Boolean).join(', '), percent: busy ? -1 : Math.round(p.percent * 100) });
}

// Done, failed or canceled: the ongoing notification goes away; a paused download keeps it.
export function end(r) {
  if (r.paused) return VideoEngine.status({ active: true, title, text: 'Paused', percent: 0, paused: true });
  VideoEngine.status({ active: false });
}

// Asked once before the first download (Android 13+), after a short explanation in the app.
export async function askNotifications() {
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

export function explain(heading, text, confirm) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'dialog' });
  dialog.innerHTML = `<h2 class="dialog-title"></h2><p class="hint"></p><div class="dialog-actions"><button class="btn btn-secondary" type="button">Not now</button><button class="btn btn-primary" type="button"></button></div>`;
  dialog.querySelector('h2').textContent = heading;
  dialog.querySelector('p').textContent = text;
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

// Settings > Notifications > Background downloads: some phones stop long downloads to save battery;
// this asks for an exemption, and for the notification permission when it is off.
export function addBatterySetting() {
  const box = document.createElement('div');
  box.className = 'field';
  box.innerHTML = '<span class="label">Background downloads</span><p class="hint" id="notify-hint" hidden>Notifications are off, so download progress is not shown and downloads may stop in the background.</p><button class="btn btn-secondary" id="notify-button" type="button" hidden>Turn on notifications</button><p class="hint" id="battery-hint"></p><button class="btn btn-secondary" id="battery-button" type="button">Allow background downloads</button>';
  $('settings-notifications').append(box);
  const refresh = async () => {
    const { enabled } = await VideoEngine.notificationStatus();
    $('notify-hint').hidden = $('notify-button').hidden = enabled;
    const { exempt } = await VideoEngine.batteryStatus();
    $('battery-hint').textContent = exempt
      ? 'Background downloads are allowed.'
      : 'If downloads stop when the screen is off, allow the app to run in the background.';
    $('battery-button').hidden = exempt;
  };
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
