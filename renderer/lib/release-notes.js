import { h } from './dom.js';

// "What's new" in the update pop-up: the first bullet list of a release's text on GitHub (the lists after it name
// the files to install), given as HTML on desktop (electron-updater) and as Markdown on Android. Only its text is
// used, never its markup. Returns the nodes to show; none when there is no list.
export function releaseNotes(text = '') {
  const items = /<ul/i.test(text) ? fromHtml(text) : fromMarkdown(text);
  if (!items.length) return [];
  return [h('p', { className: 'label', textContent: "What's new" }), h('ul', { tabIndex: 0, ariaLabel: "What's new" }, ...items.map((t) => h('li', { textContent: t })))];
}

const fromHtml = (text) => [...new DOMParser().parseFromString(text, 'text/html').querySelector('ul').children].map((li) => li.textContent.trim()).filter(Boolean);

function fromMarkdown(text) {
  const items = [];
  for (const line of text.split(/\r?\n/)) {
    const bullet = line.match(/^\s*[-*+]\s+(.+)/)?.[1];
    if (bullet) items.push(bullet.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim());
    else if (items.length && line.trim()) break; // the text after the list
  }
  return items;
}
