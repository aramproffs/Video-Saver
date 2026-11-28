import { $ } from '../lib/dom.js';

const root = $('format');
const options = $('format-options');

export const get = () => options.querySelector('input:checked').value;

export function init(onChange) {
  options.addEventListener('change', () => onChange(get()));
}

export function setDisabled(disabled) {
  root.disabled = disabled;
}
