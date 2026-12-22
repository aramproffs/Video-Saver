import { VideoEngine } from '../engine.js';

// The Electron APIs the shared main/ code uses, for Android: is the network up (main/jobs.js) and
// desktop notifications (main/notifications.js), shown as Android notifications.
export const net = { isOnline: () => navigator.onLine };

export class Notification {
  static isSupported = () => true;
  constructor({ title, body, silent, uri }) {
    this.title = title;
    this.body = body;
    this.silent = silent;
    this.uri = uri;
  }
  on() {} // tapping opens the saved file (uri), or the app without one (set natively)
  show() {
    VideoEngine.notify({ title: this.title, body: this.body || '', silent: this.silent !== false, uri: this.uri || undefined });
  }
}

export default { net, Notification };
