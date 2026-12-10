// Slowly appearing pictures ("unveil", docs/dev/media-and-pictures.md): the canvas the TV draws for a board question
// or a Quick quiz question, and the play-alone page for a quiz played on the device it is saved on (play.js).
import { unveilProgress } from '/lib/game.js';
import { h } from './ui.js';
import { reducedMotion } from './rankanim.js';

// ----- slowly appearing pictures: big blocks that get smaller, or a heavy blur that sharpens -----
// The same canvas for a board question and a Quick quiz question (`key` tells them apart), driven by the server
// clock through unveilProgress(). The clear picture is only ever drawn into the canvas once the game says the
// picture is complete; the <img> itself goes on screen only with the answer (board: `revealed`, Quick: `result`).

// Pixels: blocks across the picture at each step; after the last step the picture is clear.
const STEPS = [6, 8, 11, 16, 22, 32, 45, 64, 90, 128];
const stepAt = (u, now) => Math.min(STEPS.length, Math.floor(unveilProgress(u, now) * (STEPS.length + 1)));
// Blur: the radius (on the 1280px-wide canvas) at progress p: from BLUR_MAX down, halving every 1/BLUR_HALVINGS of the
// time (a blur looks the same amount "sharper" per halving, so this feels even), and 0 once the time is up.
const BLUR_MAX = 90;
const BLUR_HALVINGS = 6.5;
const blurAt = (u, now, reduced = reducedMotion()) => {
  let p = unveilProgress(u, now);
  if (reduced) p = Math.floor(p * STEPS.length) / STEPS.length; // in steps, like the blocks, instead of every frame
  return p >= 1 ? 0 : BLUR_MAX * 2 ** (-BLUR_HALVINGS * p);
};
// The radius is drawn in steps of about 4% (a smaller change can't be seen), so a long reveal isn't redrawn every frame.
const blurKey = (r) => (r === 0 ? '0' : String(Math.round(Math.log(r) / Math.log(1.04))));

export function unveilCanvas(q, key) {
  const u = q.unveil;
  const style = u.style === 'blur' ? 'blur' : 'pixels';
  // Keep the canvas that's already on screen (with its drawing), so updates never flash an empty picture.
  const canvas = document.querySelector(`canvas.unveil[data-q="${key}"]`) ?? h('canvas', { class: `q-img unveil ${style}`, 'data-q': key, 'data-file': q.image, 'data-style': style });
  Object.assign(canvas.dataset, { ms: u.ms, done: u.done, since: u.since ?? '' });
  return canvas;
}

function sizeCanvas(canvas, img) {
  const aspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1.5;
  const W = 1280;
  const H = Math.round(W / aspect);
  if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H });
  return { W, H, aspect };
}

function drawStep(canvas, img, step) {
  const { W, H, aspect } = sizeCanvas(canvas, img);
  const ctx = canvas.getContext('2d');
  ctx.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  if (step >= STEPS.length) {
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, W, H);
    return;
  }
  // Draw the picture tiny (each pixel becomes the average colour of a block), then blow it up without smoothing.
  const sw = STEPS[step];
  const sh = Math.max(1, Math.round(sw / aspect));
  const small = (drawStep.small ??= document.createElement('canvas'));
  Object.assign(small, { width: sw, height: sh });
  const sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(img, 0, 0, sw, sh);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, sw, sh, 0, 0, W, H);
}

// The picture blurred by `r` px. It is drawn a little bigger than the canvas so the blur's soft edge falls outside.
// A browser without canvas filters (old smart TVs) gets a cheap blur instead: the picture drawn small and scaled
// up with smoothing.
function drawBlur(canvas, img, r) {
  const { W, H, aspect } = sizeCanvas(canvas, img);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  if (r === 0) return ctx.drawImage(img, 0, 0, W, H);
  if ('filter' in ctx) {
    ctx.filter = `blur(${r}px)`;
    ctx.drawImage(img, -r, -r, W + 2 * r, H + 2 * r);
    ctx.filter = 'none';
    return;
  }
  const sw = Math.max(2, Math.round(W / (r * 1.5)));
  const sh = Math.max(2, Math.round(sw / aspect));
  const small = (drawBlur.small ??= document.createElement('canvas'));
  Object.assign(small, { width: sw, height: sh });
  const sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(img, 0, 0, sw, sh);
  ctx.drawImage(small, 0, 0, sw, sh, -r, -r, W + 2 * r, H + 2 * r);
}

// Redraws every slowly appearing picture whenever it reaches its next step. `now()` is the game's clock (the server
// clock on the TV, the browser's own when playing alone); `imageFor(file)` gives the loaded picture (an Image).
export function runUnveil(now, imageFor) {
  const tick = () => {
    for (const canvas of document.querySelectorAll('canvas.unveil')) {
      const u = { ms: Number(canvas.dataset.ms), done: Number(canvas.dataset.done), since: canvas.dataset.since === '' ? null : Number(canvas.dataset.since) };
      const img = imageFor(canvas.dataset.file);
      if (!img.complete) continue;
      canvas.dataset.pct = String(Math.round(unveilProgress(u, now()) * 100));
      if (canvas.dataset.style === 'blur') {
        const r = blurAt(u, now());
        const key = blurKey(r);
        if (key === canvas.dataset.step) continue;
        drawBlur(canvas, img, r);
        canvas.dataset.step = key;
        canvas.dataset.blur = String(Math.round(r));
      } else {
        const step = stepAt(u, now());
        if (String(step) === canvas.dataset.step) continue;
        drawStep(canvas, img, step);
        canvas.dataset.step = String(step);
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
