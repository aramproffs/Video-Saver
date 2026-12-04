import { $ } from '../lib/dom.js';

const details = $('more-options');

export function setHidden(hidden) {
  details.hidden = hidden;
}
