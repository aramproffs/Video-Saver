import { registerPlugin } from '@capacitor/core';

// Links shared to the app (share sheet), or opened in it when "Open links" is on: the link goes into
// the link field and its info is fetched, like a paste (renderer/components/url-input.js).
const VideoShare = registerPlugin('VideoShare');
const $ = (id) => document.getElementById(id);

VideoShare.addListener('link', ({ text }) => {
  if (!$('url')) return;
  window.pendingLink = text; // read by url-input when the page has not started yet
  window.dispatchEvent(new CustomEvent('shared-link', { detail: text }));
});

// Settings > Links: off by default, so the app never takes over YouTube/TikTok links unasked.
export function addLinkSetting() {
  const section = document.createElement('section');
  section.className = 'settings-section';
  section.innerHTML =
    '<h2 class="settings-title">Links</h2><label class="check"><input type="checkbox" id="open-links"><span>Open YouTube and TikTok links in Video Saver</span></label>';
  $('settings').append(section);
  const box = $('open-links');
  VideoShare.getLinkHandling().then(({ enabled }) => (box.checked = enabled));
  box.addEventListener('change', () => VideoShare.setLinkHandling({ enabled: box.checked }));
}
