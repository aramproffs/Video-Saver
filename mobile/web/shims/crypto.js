import { Buffer } from 'buffer';
import { syncScrypt } from 'scrypt-js';

// Node "crypto" calls used by main/history-store.js and main/history-lock.js, with Node's defaults
// (scrypt N=16384, r=8, p=1) so the PIN hash works the same way as on desktop.
export const randomUUID = () => globalThis.crypto.randomUUID();
export const randomBytes = (n) => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(n)));
export const scryptSync = (password, salt, length) =>
  Buffer.from(syncScrypt(Buffer.from(String(password)), Buffer.from(String(salt)), 16384, 8, 1, length));
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export default { randomUUID, randomBytes, scryptSync, timingSafeEqual };
