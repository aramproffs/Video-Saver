const { EventEmitter } = require('events');

// Number of running downloads, for the tray tooltip, taskbar and dock badge ('count' event).
const activity = new EventEmitter();
let count = 0;

activity.change = (delta) => {
  count = Math.max(0, count + delta);
  activity.emit('count', count);
};
activity.count = () => count;

module.exports = activity;
