const settings = require('./settings');

// The running playlist queue, saved after every step so it can be resumed after a crash:
// { items, opts, dir, index, entryId, done, skipped }. Cleared when the batch finishes or is canceled.
const get = () => settings.get().queue || null;
const save = (queue) => settings.save({ queue });
const update = (patch) => save({ ...get(), ...patch });
const clear = () => settings.save({ queue: null });

// For the "resume" banner: how many videos are left of how many.
function state() {
  const q = get();
  return q ? { total: q.items.length, left: q.items.length - q.index, done: q.done } : null;
}

module.exports = { get, save, update, clear, state };
