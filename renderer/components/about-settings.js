import { $ } from '../lib/dom.js';

// What Settings > About says about app updates (desktop: main/updater.js).
const STATUS = {
  checking: () => 'Checking for updates…',
  latest: () => 'Media Saver is up to date.',
  downloading: (s) => `Downloading version ${s.version}${s.percent ? ` (${s.percent}%)` : ''}…`,
  ready: (s) => `Version ${s.version} is ready. Restart to install it.`,
  available: (s) => `Version ${s.version} is available.`, // Mac: downloaded by hand
};

function showUpdate(s) {
  $('about-update').textContent = STATUS[s?.status]?.(s) || '';
  $('about-restart').hidden = s?.status !== 'ready' && s?.status !== 'available';
  $('about-restart').textContent = s?.status === 'available' ? 'Download' : 'Restart to update';
}

// Settings > About: version, app update state with "Restart to update", and links that open in the
// browser (through the host when it offers openLink; otherwise the link opens as usual).
export async function init() {
  for (const a of $('about-links').querySelectorAll('a')) {
    a.addEventListener('click', (e) => {
      if (!window.api.openLink) return;
      e.preventDefault();
      window.api.openLink(a.href);
    });
  }
  if (window.api.updateState) {
    window.api.onUpdateState(showUpdate);
    $('about-restart').addEventListener('click', () => window.api.installUpdate());
    window.api.updateState().then(showUpdate);
  }
  $('about-version').textContent = `Media Saver ${await window.api.appVersion().catch(() => '')}`;
}
