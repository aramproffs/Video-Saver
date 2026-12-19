import { $, reveal } from '../lib/dom.js';

const banner = $('recovery');
const text = $('recovery-text');

export const hide = () => (banner.hidden = true);

// Shown at launch when a playlist download stopped unexpectedly (crash, power loss, quit mid-way).
// saved: { total, left, done } from the main process, or null.
export function init(saved, { onResume, onDiscard }) {
  if (!saved) return;
  text.textContent = `A list download stopped before it finished. ${saved.left} of ${saved.total} are left.`; // also a channel's or profile's posts
  reveal(banner);
  $('recovery-resume').addEventListener('click', () => {
    banner.hidden = true;
    onResume();
  });
  $('recovery-discard').addEventListener('click', () => {
    banner.hidden = true;
    onDiscard();
  });
}
