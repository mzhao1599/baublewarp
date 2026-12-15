// The printed sheet: where the ball stands, how big the picture may be on this paper, the warped picture itself at any
// resolution, and the marks (collar strip, scale bar, ball rings, notes). Layout is in mm on the page, origin at the
// page's top-left; the far edge (behind the ball) is the top, the viewer sits at the bottom edge.
// World (core.js) <-> page: x_page = cx + X, y_page = cy - Y, where (cx, cy) is the ball's centre on the page.
import { inverseMap, sampleTarget, windowBox, centerHeight, RING_A, RING_H, DESIGN } from './core.js';

export const PAPERS = { a4: { key: 'a4', name: 'A4', w: 210, h: 297 }, letter: { key: 'letter', name: 'US Letter', w: 215.9, h: 279.4 } };
export const MARGIN = 6;            // most printers can't print the outer ~4-5 mm
export const HEAD = 22;             // band at the far edge: collar strip and scale bar
export const FOOT = 20;             // band at the near edge: where to sit, print note
export const BAR = 100;             // scale bar length (mm)
// Where the eye goes for a ball of this size (the design view: 50 cm in a straight line from the ball's centre, 30 deg up):
// its height above the table, and how far that is along the table, both in whole cm.
export const eyeSpot = d => ({ up: Math.round((centerHeight(d / 2) + DESIGN.D * Math.sin(DESIGN.e * Math.PI / 180)) / 10),
  line: Math.round(DESIGN.D / 10), along: Math.round(DESIGN.D * Math.cos(DESIGN.e * Math.PI / 180) / 10) });
export const COLLAR_LEN = 2 * Math.PI * RING_A, TAB = 6;
const MAP_STEP = 0.5;               // mm between exact inverse-map nodes; finer pixels interpolate between them

// The table region whose reflection fills the picture window (ok and inside the box), from one 2 mm map of a big
// area (cached per ball size), for each shrink from 1 down in 5% steps: the first that fits the paper inside its
// margins and bands wins. Results are cached per (size, paper, kind). fits = false only if even 45% doesn't fit.
const coarse = new Map(), layouts = new Map();
const AREA = { x0: -160, y0: -330, nx: 160, ny: 210, px: 2 };
export function layout(d, paperKey, kind) {
  const key = `${d}|${paperKey}|${kind}`;
  if (layouts.has(key)) return layouts.get(key);
  const paper = PAPERS[paperKey] || PAPERS.a4, r = d / 2, { x0, y0, nx, ny, px } = AREA;
  if (!coarse.has(d)) coarse.set(d, inverseMap({ r, ...AREA, iters: 24 }));
  const m = coarse.get(d);
  let best = null;
  for (let n = 20; n >= 9; n--) {
    const shrink = n / 20, box = windowBox(r, kind, shrink), [u0, u1, v0, v1] = box;
    let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (!m.ok[k] || m.U[k] < u0 || m.U[k] > u1 || m.V[k] < v0 || m.V[k] > v1) continue;
      const X = x0 + (i + 0.5) * px, Y = y0 + (j + 0.5) * px;
      if (X < fx0) fx0 = X; if (X > fx1) fx1 = X; if (Y < fy0) fy0 = Y; if (Y > fy1) fy1 = Y;
    }
    const fp = { x0: fx0 - 1.5 * px, x1: fx1 + 1.5 * px, y0: fy0 - 1.5 * px, y1: fy1 + 1.5 * px };  // pad by a node and a half
    const cx = paper.w / 2, cy = MARGIN + HEAD + Math.max(r + 3, fp.y1 + 2);
    const fits = cy - fp.y0 <= paper.h - MARGIN - FOOT && Math.max(-fp.x0, fp.x1) <= paper.w / 2 - MARGIN;
    best = { paper, d, r, kind, shrink, box, fp, ball: [cx, cy], fits };
    if (fits) break;
  }
  layouts.set(key, best);
  return best;
}

// The exact inverse map over the footprint, MAP_STEP apart (world coordinates); cached per layout.
const maps = new WeakMap();
export function footMap(L) {
  if (!maps.has(L)) {
    const { fp } = L, nx = Math.ceil((fp.x1 - fp.x0) / MAP_STEP) + 1, ny = Math.ceil((fp.y1 - fp.y0) / MAP_STEP) + 1;
    maps.set(L, inverseMap({ r: L.r, x0: fp.x0 - MAP_STEP / 2, y0: fp.y0 - MAP_STEP / 2, nx, ny, px: MAP_STEP }));
  }
  return maps.get(L);
}

// The whole page as a canvas at k px per mm (what the PDF and the preview both use), and its pixels in the form
// view.js traces. target: a core.js target on L.box, or null for the guides alone.
export function pageCanvas(L, k, target, opts) {
  const c = document.createElement('canvas');
  c.width = Math.round(L.paper.w * k); c.height = Math.round(L.paper.h * k);
  drawSheet(c.getContext('2d', { willReadFrequently: true }), L, k, target ? warp(L, footMap(L), target, k) : null, opts);
  return c;
}
export const pagePixels = (c, L, k) => ({ data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, k, ball: L.ball });

// The warped picture as RGBA pixels at k px per mm, covering the footprint, placed at whole page pixels (px, py).
// Each pixel takes (u, v) bilinearly from the four map nodes around it (all four must be seen) and samples the target.
export function warp(L, map, target, k) {
  const { fp, ball: [cx, cy] } = L;
  const px = Math.floor((cx + fp.x0) * k), py = Math.floor((cy - fp.y1) * k);
  const w = Math.ceil((cx + fp.x1) * k) - px, h = Math.ceil((cy - fp.y0) * k) - py;
  const data = new Uint8ClampedArray(w * h * 4).fill(255), c = new Float32Array(target.ch);
  const { U, V, ok, nx, ny } = map, mx0 = map.x0 + map.px / 2, my0 = map.y0 + map.px / 2, s = map.px;
  for (let j = 0; j < h; j++) {
    const Y = cy - (py + j + 0.5) / k, gy = (Y - my0) / s, ja = Math.floor(gy), fy = gy - ja;
    if (ja < 0 || ja >= ny - 1) continue;
    for (let i = 0; i < w; i++) {
      const X = (px + i + 0.5) / k - cx, gx = (X - mx0) / s, ia = Math.floor(gx), fx = gx - ia;
      if (ia < 0 || ia >= nx - 1) continue;
      const k00 = ja * nx + ia, k10 = k00 + 1, k01 = k00 + nx, k11 = k01 + 1;
      if (!(ok[k00] && ok[k10] && ok[k01] && ok[k11])) continue;
      const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), e = (1 - fx) * fy, f = fx * fy;
      if (!sampleTarget(target, U[k00] * a + U[k10] * b + U[k01] * e + U[k11] * f, V[k00] * a + V[k10] * b + V[k01] * e + V[k11] * f, c)) continue;
      const o = (j * w + i) * 4;
      if (target.ch === 1) data[o] = data[o + 1] = data[o + 2] = c[0] * 255 + 0.5;
      else { data[o] = c[0] * 255 + 0.5; data[o + 1] = c[1] * 255 + 0.5; data[o + 2] = c[2] * 255 + 0.5; }
    }
  }
  return { data, w, h, px, py };
}

// The ball-size circle is only a guide for the person placing the ball. Where its reflection would land in the
// greeting's window (the near side, facing the viewer) it is left out, so no faint arc shows under the words.
// Returns the circle's arcs [from, to] (radians, page orientation) whose points are clear of the window.
function sizeArcs(L) {
  const { r, box: [u0, u1, v0, v1] } = L, m = footMap(L), pad = 0.1 * Math.max(u1 - u0, v1 - v0), N = 360, arcs = [];
  let from = null;
  for (let i = 0; i <= N; i++) {
    const a = 2 * Math.PI * i / N, X = r * Math.cos(a), Y = -r * Math.sin(a);   // page y runs down; world Y runs away
    const gi = Math.round((X - m.x0 - m.px / 2) / m.px), gj = Math.round((Y - m.y0 - m.px / 2) / m.px), k = gj * m.nx + gi;
    const hit = gi >= 0 && gj >= 0 && gi < m.nx && gj < m.ny && m.ok[k] && m.U[k] > u0 - pad && m.U[k] < u1 + pad && m.V[k] > v0 - pad && m.V[k] < v1 + pad;
    if (!hit && from == null) from = a;
    if ((hit || i === N) && from != null) { arcs.push([from, hit ? a - 2 * Math.PI / N : a]); from = null; }
  }
  return arcs;
}

const INK = '#1d1d1f', GUIDE = '#b3261e';
// The whole page at k px per mm onto ctx (its canvas sized round(paper * k)). warped: the result of warp() at this k.
export function drawSheet(ctx, L, k, warped, { site = '', label = '' } = {}) {
  const { paper, r, d, ball: [cx, cy] } = L;
  ctx.save();
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (warped) ctx.putImageData(new ImageData(warped.data, warped.w, warped.h), warped.px, warped.py);
  ctx.scale(k, k);
  ctx.textBaseline = 'alphabetic';
  const font = (mm, weight = 400) => { ctx.font = `${weight} ${mm}px Helvetica, Arial, sans-serif`; };
  const text = (s, x, y, mm, { weight = 400, align = 'left', color = INK } = {}) => { font(mm, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y); };
  const L0 = MARGIN, top = MARGIN;

  // 1. collar strip (far edge, left): cut out, curl into the 24 mm ring, glue the tab under the other end
  const sx = L0, sy = top + 9;
  text('1  Cut out the collar, curl it into a ring and glue the tab.', sx, top + 3.2, 2.9, { weight: 700 });
  text(`${COLLAR_LEN.toFixed(1)} mm + tab, ${RING_H} mm tall: a ${2 * RING_A} mm ring`, sx, top + 7, 2.5, { color: '#555' });
  ctx.lineWidth = 0.25; ctx.strokeStyle = INK; ctx.setLineDash([1.2, 0.8]);
  ctx.strokeRect(sx, sy, COLLAR_LEN + TAB, RING_H);
  ctx.setLineDash([]);
  ctx.fillStyle = '#e8e8e8'; ctx.fillRect(sx + COLLAR_LEN, sy, TAB, RING_H);
  ctx.beginPath(); ctx.moveTo(sx + COLLAR_LEN, sy); ctx.lineTo(sx + COLLAR_LEN, sy + RING_H); ctx.stroke();
  text('glue', sx + COLLAR_LEN + TAB / 2, sy + RING_H / 2 + 0.9, 2.2, { align: 'center', color: '#555' });
  text('scissors on the dashed line', sx + 2, sy + RING_H / 2 + 0.9, 2.3, { color: '#888' });

  // scale bar (far edge, right): exactly BAR mm, ticks every 10 mm
  const bx = paper.w - MARGIN - BAR, by = top + 11;
  text('Check: this bar must measure exactly 100 mm.', bx, top + 3.2, 2.9, { weight: 700 });
  text('Off? Reprint at 100% (Actual size); 97 mm usually still reads.', bx, top + 7, 2.5, { color: '#555' });
  ctx.fillStyle = INK; ctx.fillRect(bx, by, BAR, 1.2);
  for (let t = 0; t <= BAR; t += 10) ctx.fillRect(Math.min(bx + t, bx + BAR - 0.3), by - (t % 50 ? 1.2 : 2.2), 0.3, t % 50 ? 1.2 : 2.2);
  text('0', bx, by + 4.4, 2.3, { align: 'left' }); text('100 mm', bx + BAR, by + 4.4, 2.3, { align: 'right' });

  // the ball's place: the collar ring (solid) and the ball's outline (dashed, a size check)
  ctx.strokeStyle = GUIDE; ctx.lineWidth = 0.35;
  ctx.beginPath(); ctx.arc(cx, cy, RING_A, 0, 2 * Math.PI); ctx.stroke();
  ctx.setLineDash([1.5, 1.2]);
  for (const [a0, a1] of sizeArcs(L)) { ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(cx - 2, cy); ctx.lineTo(cx + 2, cy); ctx.moveTo(cx, cy - 2); ctx.lineTo(cx, cy + 2); ctx.stroke();
  text(`${d / 10} cm ball: it should just cover the dashed circle`, cx, cy - r - 1.5, 2.3, { align: 'center', color: GUIDE });

  // near edge: placing the ball, where to look from, the print note
  const fy = paper.h - MARGIN - FOOT + 3;
  const { up, line, along } = eyeSpot(d);
  text('2  Stand the collar on the small red circle and the bauble on the collar, cap up.', paper.w / 2, fy, 2.8, { weight: 700, align: 'center' });
  text(`3  Sit at this edge: eyes about ${up} cm above the table, ${line} cm from the ball in a straight line (${along} cm along it).`, paper.w / 2, fy + 4, 2.8, { weight: 700, align: 'center' });
  text('Shiny mirror baubles only: glitter or matte balls don\u2019t reflect. Print at 100% (Actual size), no fit-to-page.', paper.w / 2, fy + 8, 2.4, { align: 'center', color: '#555' });
  text(`${label}${label ? '  \u00b7  ' : ''}${paper.name}  \u00b7  ${site}`, paper.w / 2, fy + 11.6, 2.3, { align: 'center', color: '#888' });
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.moveTo(paper.w / 2 - 3, fy + 13); ctx.lineTo(paper.w / 2 + 3, fy + 13); ctx.lineTo(paper.w / 2, fy + 15.5); ctx.fill();
  ctx.restore();
}
