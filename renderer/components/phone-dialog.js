import { $ } from '../lib/dom.js';
import { formatBytes } from '../lib/bytes.js';
import { qr } from '../lib/qr.js';

// "Send to your phone…" (desktop): a code to scan with a phone on the same Wi-Fi, which then saves the file from this
// computer (main/phone-share.js). Only while this window is open.
const dialog = $('phone-dialog');
const code = $('phone-code');
const state = $('phone-state');
const stop = $('phone-stop');
let turn = 0;

const say = (text, done = false) => ((state.textContent = text), state.classList.toggle('is-done', done));

export async function openPhone(item) {
  const mine = ++turn;
  listen();
  $('phone-file').textContent = item.name;
  code.replaceChildren();
  stop.textContent = 'Stop sharing';
  say('Getting ready');
  dialog.showModal();
  const r = await window.api.shareToPhone(item.id).catch((e) => ({ ok: false, error: e.message }));
  if (mine !== turn || !dialog.open) return void (dialog.open || window.api.stopSharing());
  if (!r.ok) return (stop.textContent = 'Close'), say(r.error);
  const { url, name, size, count } = r.shared;
  $('phone-file').textContent = `${name}, ${count > 1 ? `${count} files, ` : ''}${formatBytes(size)}`;
  const rows = qr(url);
  const n = rows.length;
  const dark = rows.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  code.innerHTML = `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="Code for your phone's camera"><path d="${dark}"/></svg>`;
  code.dataset.url = url;
  say('Waiting for your phone');
}

let listens = false;
const listen = () => listens || ((listens = true), window.api.onPhone(tell)); // once it is used: window.api may come after this file
function tell({ state: now, percent }) {
  if (!dialog.open) return;
  if (now === 'opened') say('Your phone found it. Press Save there.');
  else if (now === 'sending') say(`Sending, ${Math.floor(percent * 100)}%`);
  else say('Sent. You can close this window.', true), (stop.textContent = 'Close');
}
stop.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  turn++;
  window.api.stopSharing?.();
});
