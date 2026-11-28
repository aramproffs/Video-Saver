// Short bundled sounds for "Play sound": one for a finished download, another for a failed one.
const sounds = { done: new Audio('sounds/done.wav'), failed: new Audio('sounds/failed.wav') };

export function play(kind) {
  const a = sounds[kind];
  a.currentTime = 0;
  a.play().catch(() => {});
}
