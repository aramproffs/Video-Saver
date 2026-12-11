// The data Instagram and Facebook put in their web pages: JSON in <script type="application/json"> tags.
const DATA = /<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g;

// Calls f on every object of the page's data, in the scripts that contain `hint` (others are not parsed).
function walk(html, hint, f) {
  const visit = (o) => {
    if (!o || typeof o !== 'object') return;
    f(o);
    for (const v of Object.values(o)) visit(v);
  };
  for (const [, json] of html.matchAll(DATA)) {
    if (!json.includes(hint)) continue;
    try {
      visit(JSON.parse(json));
    } catch {}
  }
}

// Every value of `key` in the page's data.
function valuesOf(html, key) {
  const found = [];
  walk(html, `"${key}"`, (o) => key in o && found.push(o[key]));
  return found;
}

// A caption's first line, as a post's title ('' for none), without the invisible characters Instagram
// captions space lines with (zero-width space, invisible separator; emoji joiners stay).
const firstLine = (text) => (text || '').split('\n').map((l) => l.replace(/[​⁠-⁤﻿]/g, '').trim()).find(Boolean) || '';

module.exports = { walk, valuesOf, firstLine };
