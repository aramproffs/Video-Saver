import { VideoEngine } from '../engine.js';

// The Electron APIs the shared main/ code uses, for Android: is the network up (main/jobs.js) and
// desktop notifications (main/notifications.js), shown as Android notifications.
export const net = { isOnline: () => navigator.onLine };

export class Notification {
  static isSupported = () => true;
  constructor({ title, body, silent }) {
    this.title = title;
    this.body = body;
    this.silent = silent;
  }
  on() {} // tapping opens the app (set natively)
  show() {
    VideoEngine.notify({ title: this.title, body: this.body || '', silent: this.silent !== false });
  }
}

export default { net, Notification };
