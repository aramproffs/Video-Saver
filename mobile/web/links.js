import { registerPlugin } from '@capacitor/core';

// Links shared to the app (share sheet): the link goes into the link field and its info is fetched, like a paste (renderer/components/url-input.js).
export const VideoShare = registerPlugin('VideoShare');
const $ = (id) => document.getElementById(id);

VideoShare.addListener('link', ({ text }) => {
  if (!$('url')) return;
  window.pendingLink = text; // read by url-input when the page has not started yet
  window.dispatchEvent(new CustomEvent('shared-link', { detail: text }));
});
