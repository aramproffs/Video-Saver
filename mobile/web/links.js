import { registerPlugin } from '@capacitor/core';

// Links shared to the app (share sheet), or opened in it when "Open links" is on: the link goes into
// the link field and its info is fetched, like a paste (renderer/components/url-input.js).
export const VideoShare = registerPlugin('VideoShare');
const $ = (id) => document.getElementById(id);

VideoShare.addListener('link', ({ text }) => {
  if (!$('url')) return;
  window.pendingLink = text; // read by url-input when the page has not started yet
  window.dispatchEvent(new CustomEvent('shared-link', { detail: text }));
});

// Settings > General: a switch, off by default, so the app never takes over YouTube/TikTok links unasked.
export function addLinkSetting() {
  const row = document.createElement('label');
  row.className = 'switch';
  row.innerHTML = '<span>Open YouTube and TikTok links in Media Saver</span><input type="checkbox" role="switch" id="open-links">';
  // Android 12+ also asks the user to approve the sites, on the page that opens when the switch goes on.
  const hint = Object.assign(document.createElement('p'), { className: 'hint switch-hint', hidden: true, textContent: 'Android also needs your OK: on its "Open by default" page, turn on "Open supported links" and add the links.' });
  $('settings-general').append(row, hint);
  const box = $('open-links');
  VideoShare.getLinkHandling().then(({ enabled }) => (box.checked = enabled));
  box.addEventListener('change', async () => {
    const r = await VideoShare.setLinkHandling({ enabled: box.checked }).catch(() => ({}));
    hint.hidden = !r.settings;
  });
}
