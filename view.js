// The live preview: the same forward trace as core.js (traceRay), shaded for people. Each pixel's sight ray hits the
// ball (a tinted mirror) or the table; the ball reflects the printed page (sampled from the page raster itself, with
// every guide on it), the paper collar, the cap, or a warm room with a window and a string of lights.
import { scene, traceRay, viewRay, KIND } from './core.js';

export const TINTS = {
  silver: { name: 'Silver', rgb: [0.93, 0.94, 0.96] },
  gold: { name: 'Gold', rgb: [1.0, 0.78, 0.42] },
  red: { name: 'Red', rgb: [0.92, 0.22, 0.2] },
  green: { name: 'Green', rgb: [0.3, 0.68, 0.42] },
  blue: { name: 'Blue', rgb: [0.4, 0.58, 0.98] },
};

// room lights, as unit directions: a soft window up and to the left behind the viewer, and a sagging string of
// small warm lights behind the viewer (what a ball on a table reflects most)
const nrm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const WINDOW = nrm([-0.55, -0.5, 0.67]);
const LIGHTS = Array.from({ length: 19 }, (_, i) => {
  const t = i / 18 - 0.5, az = t * 2.4, el = 0.2 + 0.32 * (4 * t * t) + 0.05 * Math.sin(i * 1.7);
  const col = i % 5 === 2 ? [1, 0.42, 0.32] : i % 7 === 4 ? [0.55, 1, 0.6] : [1, 0.8, 0.5];
  return { d: [Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el)], col };
});
function room(x, y, z, o) {
  const el = Math.max(-1, Math.min(1, z));
  const glow = Math.exp(-((el - 0.15) ** 2) * 18) * Math.max(0, -y);              // warm lamp-lit wall behind the viewer
  let r = 0.05 + 0.07 * el + 0.12 * glow, g = 0.07 + 0.04 * el + 0.07 * glow, b = 0.065 + 0.03 * el + 0.03 * glow; // deep green-grey room
  const w = x * WINDOW[0] + y * WINDOW[1] + z * WINDOW[2];
  if (w > 0.955) { const s = Math.min(1, (w - 0.955) / 0.03); const f = s * s * (3 - 2 * s) * 0.9; r += f; g += f * 0.98; b += f * 0.94; }
  for (const L of LIGHTS) {
    const c = x * L.d[0] + y * L.d[1] + z * L.d[2];
    if (c > 0.9985) { const f = Math.exp(-(1 - c) * 2600) * 1.6; r += f * L.col[0]; g += f * L.col[1]; b += f * L.col[2]; }
  }
  o[0] = r; o[1] = g; o[2] = b;
}

// page: { data (RGBA), w, h, k (px per mm), ball: [cx, cy] page mm }. Table point (X, Y) -> page pixel.
function table(page, X, Y, r, o) {
  const fx = (page.ball[0] + X) * page.k - 0.5, fy = (page.ball[1] - Y) * page.k - 0.5;
  const dist = Math.hypot(X, Y), shade = 1 - 0.5 * Math.exp(-((dist / (0.85 * r)) ** 2)); // soft contact shadow
  if (fx >= 0 && fy >= 0 && fx < page.w - 1 && fy < page.h - 1) {
    const xa = fx | 0, ya = fy | 0, ax = fx - xa, ay = fy - ya, d = page.data, w = page.w;
    for (let c = 0; c < 3; c++) {
      const k = (ya * w + xa) * 4 + c;
      o[c] = ((d[k] * (1 - ax) + d[k + 4] * ax) * (1 - ay) + (d[k + 4 * w] * (1 - ax) + d[k + 4 * w + 4] * ax) * ay) / 255 * 0.9 * shade;
    }
    return;
  }
  const grain = 0.88 + 0.08 * Math.sin(Y * 0.21 + 2.5 * Math.sin(X * 0.013)) + 0.04 * Math.sin(Y * 0.9 + X * 0.05);
  const fade = Math.exp(-Math.max(0, dist - 220) / 500) * shade * grain;
  o[0] = 0.43 * fade; o[1] = 0.28 * fade; o[2] = 0.18 * fade;
}

// Render into out (Uint8ClampedArray RGBA, w x h). view: { r, e, az } (scene options). frame: the view-plane box
// { cu, cv, half } (half = half-height). ss: samples per side per pixel (1 or 2).
export function renderPretty(out, w, h, view, page, tint, frame, ss = 1) {
  const S = scene(view), hit = {}, c = [0, 0, 0], acc = [0, 0, 0], T = (TINTS[tint] || TINTS.silver).rgb;
  const { E } = S, scale = 2 * frame.half / h, n = ss * ss;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    acc[0] = acc[1] = acc[2] = 0;
    for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
      const u = frame.cu + (i + (si + 0.5) / ss - w / 2) * scale, v = frame.cv - (j + (sj + 0.5) / ss - h / 2) * scale;
      const d = viewRay(S, u, v);
      traceRay(S, d[0], d[1], d[2], hit);
      if (hit.kind === KIND.BG) {               // the table seen directly (or the room above it)
        if (d[2] < -1e-6) { const t = -E[2] / d[2]; table(page, E[0] + t * d[0], E[1] + t * d[1], view.r, c); }
        else { room(d[0], d[1], d[2], c); c[0] *= 0.6; c[1] *= 0.6; c[2] *= 0.6; }
      } else if (hit.kind === KIND.CAP) {        // brushed gold cap: bright in the middle, dark at its sides
        const x = Math.max(-1, Math.min(1, hit.capX / (0.22 * view.r))), s = 0.35 + 0.65 * Math.sqrt(1 - x * x) + 0.25 * Math.exp(-((x + 0.35) ** 2) * 30);
        c[0] = 0.4 * s; c[1] = 0.28 * s; c[2] = 0.09 * s;
      } else {
        if (hit.kind === KIND.SKY) room(hit.rx, hit.ry, hit.rz, c);
        else if (hit.kind === KIND.COLLAR) { c[0] = 0.78; c[1] = 0.77; c[2] = 0.75; }
        else table(page, hit.qx, hit.qy, view.r, c);
        const f = (1 - Math.max(0, hit.cosi)) ** 3;       // mirror tint fades toward white at grazing angles
        const limb = 0.72 + 0.28 * Math.min(1, Math.max(0, hit.cosi) * 4);  // a little darker at the very edge
        for (let k = 0; k < 3; k++) c[k] *= (T[k] + (1 - T[k]) * f) * limb;
      }
      acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2];
    }
    const o = (j * w + i) * 4;
    for (let k = 0; k < 3; k++) { const x = acc[k] / n; out[o + k] = 255 * Math.sqrt(x / (1 + 0.25 * x)) * 1.05; }
    out[o + 3] = 255;
  }
}
