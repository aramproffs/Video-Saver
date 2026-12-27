import { h } from './dom.js';

// Pictures of the loaded video, for Crop or turn and for subtitles in the picture: a canvas with one moment of it, turned,
// mirrored and cut as chosen. A file's is read by ffmpeg, a link's from the small copy its site plays
// (window.api.pictureAt); its thumbnail stands in until then, or when the site gives none.
const kept = new Map(); // link and second -> its image
const imageOf = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

function pictureOf(url, seconds) {
  const key = `${url} ${Math.round(seconds * 10)}`;
  if (!kept.has(key)) {
    if (kept.size > 40) kept.delete(kept.keys().next().value);
    const image = window.api.pictureAt(url, seconds).then((src) => (src ? imageOf(src) : null), () => null);
    kept.set(key, image);
    image.then((img) => img || kept.delete(key));
  }
  return kept.get(key);
}

// box: the element it is put in, first. onDraw(): its size changed, or another picture shows.
export function videoPicture(box, onDraw = () => {}) {
  const canvas = h('canvas');
  const wait = h('span', { className: 'spinner', ariaHidden: 'true' });
  box.prepend(canvas, wait);
  let image = null, ratio = 0, look = {}, turn = 0;

  const draw = () => {
    if (!image) return void (canvas.hidden = true);
    canvas.hidden = false;
    // The picture as the video has it; a thumbnail of another shape is cut to that.
    const [iw, ih] = [image.naturalWidth, image.naturalHeight];
    const shape = ratio || iw / ih;
    const [sw, sh] = iw / ih > shape ? [ih * shape, ih] : [iw, iw / shape];
    const side = [90, 270].includes(look.turn);
    const { x = 0, y = 0, w = 1, h: tall = 1 } = look;
    const [fw, fh] = side ? [sh, sw] : [sw, sh]; // turned, whole
    canvas.width = Math.max(1, Math.round(fw * w));
    canvas.height = Math.max(1, Math.round(fh * tall));
    const c = canvas.getContext('2d');
    c.translate(-x * fw, -y * fh);
    if (look.flip) c.translate(fw, 0), c.scale(-1, 1);
    c.translate(fw / 2, fh / 2);
    c.rotate(((look.turn || 0) * Math.PI) / 180);
    c.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, -sw / 2, -sh / 2, sw, sh);
    onDraw();
  };

  return {
    canvas,
    // info: the loaded video's; seconds: the moment. Resolves whether its own picture shows.
    async show(info, seconds) {
      const mine = ++turn;
      ratio = info.ratio || 0;
      box.classList.add('is-loading');
      const real = pictureOf(info.url, seconds);
      if (!image && info.thumbnail) {
        const first = await Promise.race([real, imageOf(info.thumbnail)]);
        if (mine !== turn) return false;
        image ||= first;
        draw();
      }
      const img = await real;
      if (mine !== turn) return false;
      box.classList.remove('is-loading');
      if (img) (image = img), draw();
      return !!img;
    },
    setLook(value) {
      look = value || {};
      draw();
    },
    clear() {
      turn++;
      image = null;
      box.classList.remove('is-loading');
      draw();
    },
    size: () => (image ? { width: canvas.width, height: canvas.height } : null),
  };
}
