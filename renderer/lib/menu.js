// The app's small menus (a history row's, the save folders'): popovers with .menu-item buttons.

// Opens a menu under a spot ({ right, top, bottom }: a button's box, or the pointer), right edges aligned, over it when
// there is no room below, and focuses its first item.
export function openMenu(menu, r) {
  if (!menu.matches(':popover-open')) menu.showPopover();
  const below = r.bottom + menu.offsetHeight + 8 < innerHeight;
  menu.style.top = `${Math.max(8, Math.min(below ? r.bottom + 4 : r.top - menu.offsetHeight - 4, innerHeight - menu.offsetHeight - 8))}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right, innerWidth - 8) - menu.offsetWidth)}px`;
  menu.querySelector('.menu-item:not([hidden]):not(:disabled)')?.focus();
}

// The arrow keys, Home and End go through its items.
export function menuKeys(menu) {
  menu.addEventListener('keydown', (e) => {
    const usable = [...menu.querySelectorAll('.menu-item')].filter((b) => b.checkVisibility() && !b.disabled); // some are hidden by the styles (.desktop-only)
    const now = usable.indexOf(document.activeElement);
    const to = { ArrowDown: now + 1, ArrowUp: now < 0 ? -1 : now - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined || !usable.length) return;
    e.preventDefault();
    usable.at(to % usable.length).focus();
  });
}
