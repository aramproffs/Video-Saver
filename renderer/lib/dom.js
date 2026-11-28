export const $ = (id) => document.getElementById(id);

export function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// Unhides an element and plays the enter animation once.
export function reveal(node) {
  if (!node.hidden) return;
  node.hidden = false;
  node.classList.remove('enter');
  void node.offsetWidth;
  node.classList.add('enter');
}

const svg = (d) => `<svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const icons = {
  check: svg('<circle cx="8" cy="8" r="6.5"/><path d="M5.2 8.2l1.9 1.9 3.7-4"/>'),
  alert: svg('<circle cx="8" cy="8" r="6.5"/><path d="M8 4.8v3.6M8 11h.01"/>'),
};
