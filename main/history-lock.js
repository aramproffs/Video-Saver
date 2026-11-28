const crypto = require('crypto');
const settings = require('./settings');

// Optional PIN lock for the history list. The PIN is stored as a salted scrypt hash. Unlocking lasts
// until the app restarts or "Lock now". This hides the list in the app; settings.json itself is not encrypted.
let unlocked = false;
let failures = 0;
let blockedUntil = 0;

const hashOf = (pin, salt) => crypto.scryptSync(String(pin), salt, 32);
const isSet = () => !!settings.get().pin;
const isLocked = () => isSet() && !unlocked;

function check(pin) {
  const saved = settings.get().pin;
  if (!saved) return false;
  if (Date.now() < blockedUntil) throw new Error('Too many tries. Wait 30 seconds.');
  const ok = crypto.timingSafeEqual(hashOf(pin, saved.salt), Buffer.from(saved.hash, 'hex'));
  if (ok) failures = 0;
  else if (++failures >= 5) {
    failures = 0;
    blockedUntil = Date.now() + 30000;
  }
  return ok;
}

function setPin(pin, current) {
  if (!/^\d{4,8}$/.test(String(pin))) throw new Error('Use 4 to 8 digits.');
  if (isSet() && !check(current)) throw new Error('The current PIN is wrong.');
  const salt = crypto.randomBytes(16).toString('hex');
  settings.save({ pin: { salt, hash: hashOf(pin, salt).toString('hex') } });
  unlocked = true;
}

function removePin(current) {
  if (!check(current)) throw new Error('The PIN is wrong.');
  settings.save({ pin: null });
  unlocked = false;
}

function unlock(pin) {
  if (!check(pin)) throw new Error('Wrong PIN.');
  unlocked = true;
}

const lock = () => (unlocked = false);
const state = () => ({ pinSet: isSet(), locked: isLocked() });

module.exports = { isLocked, setPin, removePin, unlock, lock, state };
