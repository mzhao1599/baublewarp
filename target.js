// What goes in the ball: a greeting set in bold capitals, or a photo, as a target raster for core.js.
// fitText is pure (the measure is passed in) so node can fuzz it; textTarget / photoTarget need a canvas.
import { makeTarget } from './core.js';

export const TW = 1200, TH = 300;   // text raster, 4:1 like the text window (the kill-test used 600 x 150)
export const PW = 640, PH = 400;    // photo raster, 1.6:1 like the photo window
export const MAX_CHARS = 16;        // hard backstop; the real limit is the letter size below
// A greeting is refused when its letters would come out smaller than those of "MERRY XMAS" (10 letters, the
// kill-test's longest greeting, which read) in the same font on the same device: the fitted size must be at least
// MIN_REL of the reference's. Relative, so a wider or narrower fallback font moves both together.
export const REF_TEXT = 'MERRY XMAS', MIN_REL = 0.95;
export const FONT = 'Arial, "Helvetica Neue", Helvetica, "Liberation Sans", Roboto, sans-serif';

// Tidy what was typed: control characters become spaces; format characters are dropped except the joiners (U+200C/D:
// emoji sequences, Persian and Indic shaping) and tag characters (flags); combining marks stay; spaces collapsed, capitals. Returns a string (maybe '').
export function clean(s) {
  const t = String(s ?? '').normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/(?![\u200c\u200d\u{e0020}-\u{e007f}])\p{Cf}/gu, '')            // other format characters: dropped, never a space
    .replace(/\s*[\u200c\u200d]+(?=\s|$)|(?<=^|\s)[\u200c\u200d]+\s*/gu, ' ')   // a joiner needs a letter on both sides
    .replace(/\s+/g, ' ').trim().toUpperCase();
  return /[^\u200c\u200d\u{e0020}-\u{e007f} ]/u.test(t) ? t : '';
}
export const graphemes = s => typeof Intl !== 'undefined' && Intl.Segmenter
  ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].length : [...s].length;

// The largest font size whose ink box fits 96% of the width and 86% of the height (the kill-test's rule), by
// bisection. measure(text, size) -> { w, h } of the ink box. Returns { ok, size, text, why }.
export function fitText(raw, measure, W = TW, H = TH) {
  const text = clean(raw);
  if (!text) return { ok: false, size: 0, text, why: 'empty' };
  if (graphemes(text) > MAX_CHARS) return { ok: false, size: 0, text, why: 'long' };
  let lo = 1, hi = H;
  while (hi - lo > 0.5) {
    const s = (lo + hi) / 2, m = measure(text, s);
    if (m.w <= W * 0.96 && m.h <= H * 0.86) lo = s; else hi = s;
  }
  const size = Math.floor(lo * 2) / 2;
  if (!(size > 0) || !isFinite(size)) return { ok: false, size: 0, text, why: 'empty' };
  if (text === REF_TEXT) return { ok: true, size, text, why: '' };
  const ref = fitText(REF_TEXT, measure, W, H).size;
  return size >= MIN_REL * ref ? { ok: true, size, text, why: '' } : { ok: false, size, text, why: 'long' };
}

// canvas measure for fitText
export const canvasMeasure = (ctx, font = FONT) => (text, s) => {
  ctx.font = `700 ${s}px ${font}`;
  const m = ctx.measureText(text);
  return { w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent };
};

let tctx;
const ctx2d = (w, h) => {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return c.getContext('2d', { willReadFrequently: true });
};
// The greeting set in the text window's raster, centred on its ink box. Returns { fit, target(box) } or the refusal.
export function textTarget(raw) {
  tctx ||= ctx2d(TW, TH);
  const ctx = tctx;
  const fit = fitText(raw, canvasMeasure(ctx));
  if (!fit.ok) return { fit };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, TW, TH);
  ctx.font = `700 ${fit.size}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(fit.text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  ctx.fillStyle = '#000';
  ctx.fillText(fit.text, (TW - w) / 2 + m.actualBoundingBoxLeft, (TH - h) / 2 + m.actualBoundingBoxAscent);
  const px = ctx.getImageData(0, 0, TW, TH).data, g = new Float32Array(TW * TH);
  for (let k = 0; k < g.length; k++) g[k] = (0.299 * px[4 * k] + 0.587 * px[4 * k + 1] + 0.114 * px[4 * k + 2]) / 255;
  return { fit, target: box => makeTarget(g, TW, TH, 1, box) };
}

// A photo, centre-cropped to 1.6:1, downscaled first, contrast stretched (1st-99th percentile of brightness).
// file: a Blob. Returns a target factory (box -> target). Throws a plain-words Error when the browser can't read it.
// A picture smaller than MIN_PHOTO px on its short side is refused (it would print as a flat blur); one bigger than
// MAX_PHOTO px on its long side is shrunk while it is decoded, so a huge photo never sits in memory at full size.
export const MIN_PHOTO = 100, MAX_PHOTO = 2048;
export const photoScale = (w, h) => {
  if (!(w > 0 && h > 0)) return { ok: false, why: 'That picture is empty.' };
  if (Math.min(w, h) < MIN_PHOTO) return { ok: false, why: `That picture is too small (${w} × ${h} px). Use one at least ${MIN_PHOTO} px on each side.` };
  const s = Math.min(1, MAX_PHOTO / Math.max(w, h));
  return { ok: true, w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)), shrunk: s < 1 };
};
// The picture's size (EXIF turn applied) without decoding it into a bitmap.
const naturalSize = file => new Promise(res => {
  const url = URL.createObjectURL(file), im = new Image();
  const done = v => { URL.revokeObjectURL(url); res(v); };
  im.onload = () => done({ w: im.naturalWidth, h: im.naturalHeight });
  im.onerror = () => done(null);
  im.src = url;
});
export async function photoTarget(file) {
  const cant = new Error('That file isn’t a picture this browser can open. Try a JPEG or PNG.');
  let bmp;
  try {
    const nat = await naturalSize(file), sc = nat && photoScale(nat.w, nat.h);
    if (sc && !sc.ok) throw Object.assign(new Error(sc.why), { plain: true });
    bmp = sc?.shrunk ? await createImageBitmap(file, { resizeWidth: sc.w, resizeHeight: sc.h, resizeQuality: 'high' }) : await createImageBitmap(file);
  } catch (e) { throw e.plain ? e : cant; }
  const ctx = ctx2d(PW, PH), sw = bmp.width, sh = bmp.height, sc = photoScale(sw, sh);
  if (!sc.ok) { bmp.close?.(); throw new Error(sc.why); }
  const a = PW / PH, cw = sw / sh > a ? sh * a : sw, ch = sw / sh > a ? sh : sw / a;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
  ctx.drawImage(bmp, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, PW, PH);
  bmp.close?.();
  const px = ctx.getImageData(0, 0, PW, PH).data, n = PW * PH, hist = new Uint32Array(256);
  for (let k = 0; k < n; k++) hist[(0.299 * px[4 * k] + 0.587 * px[4 * k + 1] + 0.114 * px[4 * k + 2]) | 0]++;
  const pct = q => { let acc = 0; for (let i = 0; i < 256; i++) if ((acc += hist[i]) >= q * n) return i; return 255; };
  const lo = pct(0.01), hi = Math.max(pct(0.99), lo + 1), rgb = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) rgb[3 * k + c] = Math.min(1, Math.max(0, (px[4 * k + c] - lo) / (hi - lo)));
  return box => makeTarget(rgb, PW, PH, 3, box);
}
