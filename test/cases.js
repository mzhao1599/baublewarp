// Browser side of test/browser.mjs (loaded into the real page by headless Chrome). Everything here runs the shipped
// modules with the browser's own fonts and canvas: the same path as the Download button.
import { renderGrey, SIZES } from '../core.js';
import { layout, pageCanvas, pagePixels, PAPERS } from '../sheet.js';
import { textTarget, fitText, canvasMeasure, clean, graphemes, MAX_CHARS, MIN_REL, REF_TEXT } from '../target.js';
import { renderPretty } from '../view.js';
import { makePdf, pngDpi } from '../pdf.js';
import { encodeState, decodeState } from '../share.js';
import { SITE_URL } from '../config.js';

export const K300 = 300 / 25.4;
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// the printed page for a greeting, exactly as the PDF makes it
export function sheetFor(text, d, paper, k = K300) {
  const L = layout(d, paper, 'text'), t = textTarget(text);
  if (!t.fit.ok) return { L, fit: t.fit };
  return { L, c: pageCanvas(L, k, t.target(L.box), { site: SITE_URL, label: clean(text) }), fit: t.fit };
}
// the page raster as a core.js print (grey, rows running away from the viewer, world mm)
function asPrint(c, L, k) {
  const { width: W, height: H } = c, px = c.getContext('2d').getImageData(0, 0, W, H).data, img = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const o = ((H - 1 - j) * W + i) * 4;
    img[j * W + i] = (0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]) / 255;
  }
  return { img, ch: 1, nx: W, ny: H, x0: -L.ball[0], y0: L.ball[1] - H / k, px: 1 / k };
}
function png(img, n) {
  const c = canvas(n, n), ctx = c.getContext('2d'), d = ctx.createImageData(n, n);
  for (let k = 0; k < n * n; k++) { d.data[4 * k] = d.data[4 * k + 1] = d.data[4 * k + 2] = Math.max(0, Math.min(1, img[k])) * 255; d.data[4 * k + 3] = 255; }
  ctx.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}

export const TEXTS = ['MERRY XMAS', 'NOEL 2026', 'HI MOM', 'LOVE YOU', 'JOY', 'HO HO HO', 'TO ANNA', 'PEACE!', 'HAPPY 2027', 'FOR GRAN', 'XOXO', 'SANTA'];
export const CONDS = {
  nominal: {}, 'e-10': { de: -10 }, 'e-5': { de: -5 }, 'e+5': { de: 5 }, 'e+10': { de: 10 }, 'table level (e-30)': { de: -30 },
  'az-15': { az: -15 }, 'az+15': { az: 15 }, D300: { D: 300 }, D800: { D: 800 }, 'dr-1': { dr: -1 }, 'dr+1': { dr: 1 },
  'place(3,0)': { place: [3, 0] }, 'place(0,3)': { place: [0, 3] }, 'place(0,-3)': { place: [0, -3] }, cap30: { cap: 30 }, 'oblate1.04': { obl: 1.04 },
  cornerA: { de: -10, az: 15, D: 300, dr: -1, place: [3, -3], cap: 30 }, cornerB: { de: 10, az: -15, D: 800, dr: -1, place: [3, -3], cap: 30 },
};
// Grey views (the kill-test's renderer) of the 300 dpi page, for OCR. sizes: extra [d, paper] runs at 3 conditions.
export function ocrCases({ texts = TEXTS, conds = CONDS, sizes = [[60, 'a4'], [90, 'letter'], [100, 'a4'], [100, 'letter']], n = 320 } = {}) {
  const out = [];
  const run = (text, d, paper, names) => {
    const s = sheetFor(text, d, paper);
    if (!s.c) { out.push({ text, d, paper, refused: s.fit.why }); return; }
    const pr = asPrint(s.c, s.L, K300), r = d / 2;
    for (const cn of names) {
      const p = conds[cn] || CONDS[cn];
      const v = renderGrey(pr, { r: r + (p.dr || 0), e: 30 + (p.de || 0), D: p.D || 500, az: p.az || 0, place: p.place || [0, 0], oblate: p.obl || 1, capTilt: p.cap || 0 }, n, 1.12 * r);
      out.push({ text, d, paper, cond: cn, shrink: s.L.shrink, png: png(v, n) });
    }
  };
  for (const t of texts) run(t, 70, 'a4', Object.keys(conds));
  for (const [d, paper] of sizes) for (const t of texts.slice(0, 4)) run(t, d, paper, ['nominal', 'cornerA', 'cornerB']);
  return out;
}

// One preview from the page's own pretty renderer (fonts, tint, guides): what a visitor sees.
export function prettyCase(text = 'MERRY XMAS', tint = 'silver', w = 420) {
  const s = sheetFor(text, 70, 'a4', 4), r = 35, data = new Uint8ClampedArray(w * w * 4);
  renderPretty(data, w, w, { r, e: 30, az: 0 }, pagePixels(s.c, s.L, 4), tint, { cu: 0, cv: 0.06 * r, half: 1.36 * r }, 2);
  const c = canvas(w, w); c.getContext('2d').putImageData(new ImageData(data, w, w), 0, 0);
  return c.toDataURL('image/png');
}

// Random greetings and sizes through the whole path. Never throws; refusals are clean; accepted text leaves ink.
export function fuzz(count = 300, seed = 1) {
  let x = seed >>> 0 || 1;
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32), pick = a => a[Math.floor(rnd() * a.length)];
  const POOLS = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789', ' !?.,&\'-+#@', 'ÉÑÜÅßŁ',
    ['🎄', '❤️', '👨‍👩‍👧', '⭐', '🎅🏽'], 'שלוםمرحبا', 'éäõ',
    'メリー圣誕', '\u0000\u0007\t\n\r\u001b\u007f', '​‍ ‮﻿', 'WÆM'];
  const res = { n: 0, accepted: 0, refusedLong: 0, refusedEmpty: 0, errors: [], noInk: [], badRefusal: [], cases: [] };
  const sizes = SIZES, papers = Object.keys(PAPERS);
  for (let i = 0; i < count; i++) {
    const len = Math.floor(rnd() ** 2 * 34);
    let s = '';
    for (let k = 0; k < len; k++) { const p = pick(POOLS); s += typeof p === 'string' ? pick([...p]) : pick(p); }
    const d = pick(sizes), paper = pick(papers);
    res.n++;
    try {
      const sh = sheetFor(s, d, paper, 2);
      if (!sh.fit.ok) {
        if (sh.fit.why === 'long') res.refusedLong++; else if (sh.fit.why === 'empty') res.refusedEmpty++; else res.badRefusal.push(s);
        if (sh.fit.why === 'empty' && clean(s)) res.badRefusal.push(s);
        continue;
      }
      res.accepted++;
      if (!(sh.fit.size >= MIN_REL * textTarget(REF_TEXT).fit.size) || graphemes(clean(s)) > MAX_CHARS) res.badRefusal.push(s);
      // ink inside the footprint (the guides are red / grey; ink is near-black or coloured emoji, any non-white)
      const { L } = sh, k = 2, d0 = sh.c.getContext('2d').getImageData(Math.floor((L.ball[0] + L.fp.x0) * k), Math.floor((L.ball[1] - L.fp.y1) * k),
        Math.ceil((L.fp.x1 - L.fp.x0) * k), Math.ceil((L.fp.y1 - L.fp.y0) * k)).data;
      let ink = 0; for (let o = 0; o < d0.length; o += 4) ink += d0[o] + d0[o + 1] + d0[o + 2] < 600;
      if (!ink) res.noInk.push(s);
      const v = new Uint8ClampedArray(32 * 32 * 4);
      renderPretty(v, 32, 32, { r: d / 2, e: 5 + rnd() * 60, az: -35 + rnd() * 70 }, pagePixels(sh.c, L, k), pick(['silver', 'gold', 'red', 'nope']), { cu: 0, cv: 0, half: 1.4 * d / 2 });
    } catch (e) { res.errors.push({ s, d, paper, err: String(e && e.stack || e) }); }
  }
  return res;
}

// The length cap in other fonts (a phone without Arial): the default fits and long greetings are refused in each.
export function fontChecks() {
  const ctx = canvas(10, 10).getContext('2d'), out = {};
  for (const font of ['Verdana', '"Arial Narrow", "Helvetica Neue Condensed", sans-serif', 'Georgia', 'sans-serif'])
    out[font] = Object.fromEntries(['MERRY XMAS', 'NOEL 2026', 'HAPPY 2027', 'MERRY CHRISTMAS', 'HAPPY HOLIDAYS'].map(t => [t, fitText(t, canvasMeasure(ctx, font)).ok]));
  return out;
}

// The share fragment: round trips, and malformed fragments never throw.
export function shareChecks() {
  const bad = [];
  for (const text of ['MERRY XMAS', 'TO ANNA & JO', '100% JOY', '#1 GRAN', 'A=B?C', '🎄 NOEL', 'שלום']) {
    const st = { text, d: 80, paper: 'letter', tint: 'gold' }, back = decodeState(encodeState(st));
    if (back.text !== text || back.d !== 80 || back.paper !== 'letter' || back.tint !== 'gold') bad.push({ text, back });
  }
  for (const h of ['', '#', '#t=%', '#t=%E0%A4%A', '#d=NaN&p=__proto__&b=constructor', '#d=7.5', '#t=' + 'A'.repeat(100000), '#%%%%&&&==', '#p=toString']) {
    try { const s = decodeState(h); if (s.paper || s.tint || (s.d && !SIZES.includes(s.d)) || (s.text && s.text.length > 400)) bad.push({ h: h.slice(0, 40), s: JSON.stringify(s).slice(0, 80) }); }
    catch (e) { bad.push({ h: h.slice(0, 40), err: String(e) }); }
  }
  return bad;
}

// The two files, as the buttons make them (base64), for A4 and Letter.
export async function files(text = 'MERRY XMAS', d = 70) {
  const out = {}, b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  for (const paper of Object.keys(PAPERS)) {
    const s = sheetFor(text, d, paper);
    const pdf = new Uint8Array(await (await makePdf(s.c, s.L.paper, 300)).arrayBuffer());
    const png = pngDpi(new Uint8Array(await (await new Promise(r => s.c.toBlob(r, 'image/png'))).arrayBuffer()), 300);
    out[paper] = { pdf: b64(pdf), png: b64(png), ball: s.L.ball, w: s.c.width, h: s.c.height, paper: s.L.paper };
  }
  return out;
}
