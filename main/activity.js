const { EventEmitter } = require('events');

// Number of running downloads, for the tray tooltip, taskbar and dock badge ('count' event).
const activity = new EventEmitter();
let count = 0;

activity.change = (delta) => {
  count = Math.max(0, count + delta);
  activity.emit('count', count);
};
activity.count = () => count;
// Downloads waiting in Up next (the page's queue, not kept after quitting): quitting asks first (tray.js).
let waiting = 0;
activity.setWaiting = (n) => (waiting = Math.max(0, Number(n) || 0));
activity.waiting = () => waiting;

module.exports = activity;
