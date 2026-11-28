// Which shell runs the UI. Desktop: Electron's preload already set window.api.
// Android: Capacitor's bridge is present, so load the Android version of window.api first.
export const isAndroid = window.Capacitor?.getPlatform?.() === 'android';

document.documentElement.dataset.platform = isAndroid ? 'android' : 'desktop';
if (isAndroid) await import('./mobile/android-api.js');
