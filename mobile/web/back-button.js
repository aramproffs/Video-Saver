import { App } from '@capacitor/app';

// Android back: close the topmost dialog or panel; otherwise move the app to the background.
// Never close the app, since its downloads (and their history updates) run in this page.
App.addListener('backButton', () => {
  const dialog = [...document.querySelectorAll('dialog[open]')].pop();
  if (dialog) {
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel); // our dialogs answer "Cancel" on this, like Esc on desktop
    if (!cancel.defaultPrevented) dialog.close();
    return;
  }
  const panel = document.querySelector(':popover-open');
  if (panel) return panel.hidePopover();
  App.minimizeApp();
});
