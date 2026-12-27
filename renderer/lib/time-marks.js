import { h } from './dom.js';
import { formatDuration } from './time.js';

// Times under a slider that stands for a video (the clip bar, "Look at another moment"): its start, its length and as many
// round ones between them as fit the width. box: an element as wide as the way the slider's thumb goes.
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];

export function timeMarks(box) {
  let seconds = 0;
  const draw = () => {
    const width = box.clientWidth;
    if (!width || !seconds) return;
    const room = seconds >= 3600 ? 72 : 56; // of one time, in pixels
    const step = STEPS.find((s) => (width * s) / seconds >= room) || seconds;
    const times = [0];
    for (let t = step; ((seconds - t) * width) / seconds >= room; t += step) times.push(t);
    box.replaceChildren(
      ...[...times, seconds].map((t) => {
        const mark = h('span', { textContent: formatDuration(t) });
        mark.style.left = `${(100 * t) / seconds}%`;
        return mark;
      })
    );
  };
  new ResizeObserver(draw).observe(box);
  // The video's length; without one there are no marks.
  return (length) => {
    seconds = length || 0;
    box.replaceChildren();
    draw();
  };
}
