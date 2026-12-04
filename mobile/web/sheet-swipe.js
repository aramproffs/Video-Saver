// Android Settings sheet: drag its title bar (the handle) down to close it; Back and a tap on the dimmed
// page close it too. A pull past a third of its height, or a flick, closes it; otherwise it springs back.
const sheet = document.getElementById('settings');
const head = sheet.querySelector('.settings-head');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let startY = 0;
let startTime = 0;
let pulled = 0;
let dragging = false;

head.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || e.target.closest('button')) return;
  dragging = true;
  startY = e.touches[0].clientY;
  startTime = Date.now();
  pulled = 0;
  sheet.style.transition = 'none';
}, { passive: true });

head.addEventListener('touchmove', (e) => {
  if (!dragging) return;
  pulled = Math.max(0, e.touches[0].clientY - startY);
  sheet.style.transform = `translateY(${pulled}px)`;
}, { passive: true });

function release() {
  if (!dragging) return;
  dragging = false;
  const flick = pulled > 16 && pulled / (Date.now() - startTime) > 0.11; // px per ms
  const close = pulled > sheet.offsetHeight / 3 || flick;
  const done = () => {
    if (close) sheet.hidePopover();
    sheet.style.removeProperty('transform');
    sheet.style.removeProperty('transition');
  };
  if (still.matches || !pulled) return done();
  // Slide the rest of the way out (or back), then clear the drag styles for the next opening.
  sheet.style.transition = 'transform var(--dur) var(--ease-out)';
  sheet.style.transform = close ? 'translateY(100%)' : 'translateY(0)';
  sheet.addEventListener('transitionend', done, { once: true });
}

head.addEventListener('touchend', release);
head.addEventListener('touchcancel', release);
