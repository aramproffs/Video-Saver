// Node "events" for the shared code in the WebView (main/activity.js uses on/emit).
export class EventEmitter {
  #handlers = new Map();
  on(name, fn) {
    if (!this.#handlers.has(name)) this.#handlers.set(name, new Set());
    this.#handlers.get(name).add(fn);
    return this;
  }
  off(name, fn) {
    this.#handlers.get(name)?.delete(fn);
    return this;
  }
  emit(name, ...args) {
    this.#handlers.get(name)?.forEach((fn) => fn(...args));
    return true;
  }
}
export default { EventEmitter };
