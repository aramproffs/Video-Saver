import { $, h } from '../lib/dom.js';
import * as cookies from './cookie-settings.js';

// "Add cookies" next to an error that asks for sign-in cookies: opens Settings at Sign-in cookies; once some are saved
// there, Settings closes and the step that failed runs again. Closing Settings without saving forgets it.
export const wantsCookies = (text) => /\bcookies\b.*\bin Settings\b/i.test(text || '');

export const cookieButton = (text, again) =>
  wantsCookies(text) && again ? [h('button', { className: 'btn btn-secondary', type: 'button', textContent: 'Add cookies', onclick: () => addCookies(again) })] : [];

export function addCookies(again) {
  $('settings').showPopover();
  cookies.focusImport(() => {
    $('settings').hidePopover();
    again();
  });
}
