// Which shell runs the UI. Desktop: Electron's preload already set window.api.
// Android: Capacitor's bridge is present, so load the Android version of window.api first.
export const isAndroid = window.Capacitor?.getPlatform?.() === 'android';

document.documentElement.dataset.platform = isAndroid ? 'android' : 'desktop';
// Mac: parts marked .not-mac are hidden, such as the tray switch (closing the window never quits there).
if (!isAndroid && /Mac/i.test(navigator.platform)) document.documentElement.dataset.os = 'mac';
if (isAndroid) await import('./mobile/android-api.js');
