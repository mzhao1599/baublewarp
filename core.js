// Geometry of a mirror ball standing on a paper collar on a printed sheet. Pure math, no DOM: it runs in node too.
// A port of the kill-test model (test/ref/bw.py), checked against it by test/parity.mjs. Units: mm. The table is
// z = 0, the ball's centre is above the origin of the table, and the viewer sits toward -y (the sheet's near edge).
// Two independent directions, as in the kill-test:
//   inverseMap: for each spot of the table, which point of the view (u, v) its reflection lands on (makes the print)
//   traceRay:   from the eye, what one ray sees (ball, cap, collar, reflected table or room) (checks the print)

export const RING_A = 12;   // paper collar radius (24 mm ring)
export const RING_H = 6;    // paper collar height
export const DESIGN = { e: 30, D: 500 };  // eye 30 degrees up, 50 cm from the ball's centre
export const SIZES = [60, 70, 80, 90, 100]; // ball diameters offered (mm)

// The window in the view plane (through the ball's centre, facing the eye) that the picture fills, per radius: the
// largest box in the ball's lower band that stays clear of the limb, fitted by the kill-test (fit.py) at r = 35 mm,
// eye 30 degrees. Text is 4:1, a photo 1.6:1. shrink scales it about its centre (a big ball on a small sheet).
const WT = [-0.6048, 0.6048, -0.7441411764705882, -0.44174117647058825];
const WI = [-0.35839999999999994, 0.35839999999999994, -0.8828235294117647, -0.4348235294117647];
export function windowBox(r, kind = 'text', shrink = 1) {
  const b = (kind === 'text' ? WT : WI).map(x => x * r);
  const cu = (b[0] + b[1]) / 2, cv = (b[2] + b[3]) / 2, hw = (b[1] - b[0]) / 2 * shrink, hh = (b[3] - b[2]) / 2 * shrink;
  return [cu - hw, cu + hw, cv - hh, cv + hh];
}

export const centerHeight = (r, lift = RING_H, a = RING_A) => lift + Math.sqrt(r * r - a * a);
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function eyePos(C, D, eDeg, azDeg = 0) {
  const e = eDeg * Math.PI / 180, az = azDeg * Math.PI / 180;
  return [C[0] + D * Math.sin(az) * Math.cos(e), C[1] - D * Math.cos(az) * Math.cos(e), C[2] + D * Math.sin(e)];
}
export function camera(E, C) {
  const fwd = unit([C[0] - E[0], C[1] - E[1], C[2] - E[2]]);
  const right = unit([fwd[1], -fwd[0], 0]);           // fwd x (0, 0, 1)
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  return { fwd, right, up };
}

// For the table points (x0 + (i + .5) px, y0 + (j + .5) px), i < nx, j < ny: the view-plane point (u, v) whose sight
// ray reflects off the ball onto it, and ok = 1 where that reflection is seen (faces the eye, clears the collar).
// The reflection point lies in the plane of eye, centre and table point; a bisection on its angle finds it.
export function inverseMap({ r, e = DESIGN.e, D = DESIGN.D, x0, y0, nx, ny, px, iters = 36 }) {
  const C = [0, 0, centerHeight(r)], E = eyePos(C, D, e), { fwd, right, up } = camera(E, C);
  const a = unit([E[0] - C[0], E[1] - C[1], E[2] - C[2]]), Ed = Math.hypot(E[0] - C[0], E[1] - C[1], E[2] - C[2]);
  const fC = (C[0] - E[0]) * fwd[0] + (C[1] - E[1]) * fwd[1] + (C[2] - E[2]) * fwd[2];
  const U = new Float32Array(nx * ny), V = new Float32Array(nx * ny), ok = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = y0 + (j + 0.5) * px;
    for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * px, k = j * nx + i;
      const q0 = x - C[0], q1 = y - C[1], q2 = -C[2];
      const qa = q0 * a[0] + q1 * a[1] + q2 * a[2];
      const b0 = q0 - qa * a[0], b1 = q1 - qa * a[1], b2 = q2 - qa * a[2], bn = Math.hypot(b0, b1, b2), bd = Math.max(bn, 1e-9);
      const bh0 = b0 / bd, bh1 = b1 / bd, bh2 = b2 / bd;
      let lo = 0, hi = Math.atan2(bn, qa);
      for (let it = 0; it < iters; it++) {
        const t = 0.5 * (lo + hi), c = Math.cos(t), s = Math.sin(t), p0 = r * c, p1 = r * s;
        let e0 = Ed - p0, e1 = -p1; const el = Math.hypot(e0, e1); e0 /= el; e1 /= el;
        let w0 = qa - p0, w1 = bn - p1; const wl = Math.hypot(w0, w1); w0 /= wl; w1 /= wl;
        if (c * (e1 + w1) - s * (e0 + w0) > 0) lo = t; else hi = t;
      }
      const t = 0.5 * (lo + hi), c = Math.cos(t), s = Math.sin(t);
      let vis = c > r / Ed && ((qa - r * c) * c + (bn - r * s) * s) > 0 && ((Ed - r * c) * c + (-r * s) * s) > 0;
      const P0 = C[0] + r * (c * a[0] + s * bh0), P1 = C[1] + r * (c * a[1] + s * bh1), P2 = C[2] + r * (c * a[2] + s * bh2);
      if (vis) { // the table point must be outside the collar, and the reflected segment P -> Q must clear it
        vis = Math.hypot(x - C[0], y - C[1]) > RING_A;
        const sh = Math.min(Math.max((P2 - RING_H) / P2, 0), 1);
        const hp0 = P0 - C[0], hp1 = P1 - C[1], hd0 = x - P0, hd1 = y - P1;
        const ss = Math.min(Math.max(-(hp0 * hd0 + hp1 * hd1) / Math.max(hd0 * hd0 + hd1 * hd1, 1e-9), sh), 1);
        vis = vis && Math.hypot(hp0 + ss * hd0, hp1 + ss * hd1) > RING_A;
      }
      const d0 = P0 - E[0], d1 = P1 - E[1], d2 = P2 - E[2], sc = fC / (d0 * fwd[0] + d1 * fwd[1] + d2 * fwd[2]);
      const X0 = E[0] + sc * d0 - C[0], X1 = E[1] + sc * d1 - C[1], X2 = E[2] + sc * d2 - C[2];
      U[k] = X0 * right[0] + X1 * right[1] + X2 * right[2];
      V[k] = X0 * up[0] + X1 * up[1] + X2 * up[2];
      ok[k] = vis ? 1 : 0;
    }
  }
  return { U, V, ok, x0, y0, nx, ny, px };
}

// A picture placed on a view-plane box: data holds ch floats per pixel, 0 = ink, 1 = white (or RGB 0..1).
// sample() is bilinear like the kill-test's Target.sample; outside the box it gives white and returns false.
export function makeTarget(data, w, h, ch, box) { return { data, w, h, ch, box }; }
export function sampleTarget(t, u, v, out) {
  const [u0, u1, v0, v1] = t.box, { w, h, ch, data } = t;
  const x = (u - u0) / (u1 - u0) * (w - 1), y = (v1 - v) / (v1 - v0) * (h - 1);
  if (!(x >= 0 && x <= w - 1 && y >= 0 && y <= h - 1)) { for (let c = 0; c < ch; c++) out[c] = 1; return false; }
  const xi = Math.min(x, w - 1.001), yi = Math.min(y, h - 1.001), xa = xi | 0, ya = yi | 0, fx = xi - xa, fy = yi - ya;
  const k00 = (ya * w + xa) * ch, k10 = k00 + ch, k01 = k00 + w * ch, k11 = k01 + ch;
  for (let c = 0; c < ch; c++)
    out[c] = data[k00 + c] * (1 - fx) * (1 - fy) + data[k10 + c] * fx * (1 - fy) + data[k01 + c] * (1 - fx) * fy + data[k11 + c] * fx * fy;
  return true;
}

// The print at the map's own resolution (one pixel per map node): what the kill-test's make_print returns.
export function printFromMap(map, target) {
  const n = map.nx * map.ny, ch = target.ch, img = new Float32Array(n * ch).fill(1), px = new Float32Array(ch);
  for (let k = 0; k < n; k++) if (map.ok[k] && sampleTarget(target, map.U[k], map.V[k], px)) for (let c = 0; c < ch; c++) img[k * ch + c] = px[c];
  return { img, ch, nx: map.nx, ny: map.ny, x0: map.x0, y0: map.y0, px: map.px };
}
// A raster laid on the table (pixel centres at x0 + (i + .5) px): bilinear like the kill-test's sample_print.
export function samplePrint(pr, x, y, out) {
  const { nx, ny, ch, img } = pr;
  const ix = (x - pr.x0) / pr.px - 0.5, iy = (y - pr.y0) / pr.px - 0.5;
  if (!(ix >= 0 && ix <= nx - 1 && iy >= 0 && iy <= ny - 1)) return false;
  const xi = Math.min(ix, nx - 1.001), yi = Math.min(iy, ny - 1.001), xa = xi | 0, ya = yi | 0, fx = xi - xa, fy = yi - ya;
  const k00 = (ya * nx + xa) * ch, k10 = k00 + ch, k01 = k00 + nx * ch, k11 = k01 + ch;
  for (let c = 0; c < ch; c++)
    out[c] = img[k00 + c] * (1 - fx) * (1 - fy) + img[k10 + c] * fx * (1 - fy) + img[k01 + c] * (1 - fx) * fy + img[k11 + c] * fx * fy;
  return true;
}

// ---------------- forward: what the eye sees ----------------
// A scene: the real ball (radius r, maybe flattened by oblate, maybe off its ring by place), the eye at (D, e, az)
// around it, and the cap (a cylinder of radius capFrac r on the top, tilted toward the eye by capTilt degrees).
export function scene({ r, e = DESIGN.e, D = DESIGN.D, az = 0, place = [0, 0], oblate = 1, capTilt = 0, capFrac = 0.22, capLen = 0.3 }) {
  const C = [place[0], place[1], centerHeight(r)], E = eyePos(C, D, e, az), cam = camera(E, C);
  const tilt = capTilt * Math.PI / 180, tw = unit([E[0] - C[0], E[1] - C[1], 0]);
  const axis = [Math.sin(tilt) * tw[0], Math.sin(tilt) * tw[1], Math.cos(tilt) + Math.sin(tilt) * tw[2]];
  return { r, C, E, cam, radii: [r, r, r * oblate], axis, rc: capFrac * r, capLen, zc0: Math.sqrt(r * r - (capFrac * r) ** 2) };
}
export const KIND = { BG: 0, SKY: 1, TABLE: 2, COLLAR: 3, CAP: 4 };
// One sight ray from the eye along unit (dx, dy, dz). Fills hit: kind, the table point (qx, qy) for TABLE, the
// reflected direction (rx, ry, rz) for SKY/TABLE, cosi = cos of the angle of incidence on the ball.
export function traceRay(S, dx, dy, dz, hit) {
  const { C, E, radii, axis, rc, r, capLen, zc0 } = S;
  const o0 = (E[0] - C[0]) / radii[0], o1 = (E[1] - C[1]) / radii[1], o2 = (E[2] - C[2]) / radii[2];
  const a0 = dx / radii[0], a1 = dy / radii[1], a2 = dz / radii[2];
  const A = a0 * a0 + a1 * a1 + a2 * a2, B = 2 * (a0 * o0 + a1 * o1 + a2 * o2), Cc = o0 * o0 + o1 * o1 + o2 * o2 - 1;
  const disc = B * B - 4 * A * Cc, ball = disc > 0, tS = ball ? (-B - Math.sqrt(disc)) / (2 * A) : Infinity;
  // cap: a cylinder about axis through C, from just under the ball's surface to (1 + capLen) r, and its top disc
  const oe0 = E[0] - C[0], oe1 = E[1] - C[1], oe2 = E[2] - C[2];
  const oal = oe0 * axis[0] + oe1 * axis[1] + oe2 * axis[2], dal = dx * axis[0] + dy * axis[1] + dz * axis[2];
  const op0 = oe0 - oal * axis[0], op1 = oe1 - oal * axis[1], op2 = oe2 - oal * axis[2];
  const dp0 = dx - dal * axis[0], dp1 = dy - dal * axis[1], dp2 = dz - dal * axis[2];
  const ca = dp0 * dp0 + dp1 * dp1 + dp2 * dp2, cb = 2 * (dp0 * op0 + dp1 * op1 + dp2 * op2), cc = op0 * op0 + op1 * op1 + op2 * op2 - rc * rc;
  const cd = cb * cb - 4 * ca * cc, tc = (-cb - Math.sqrt(Math.max(cd, 0))) / (2 * Math.max(ca, 1e-12)), alc = oal + tc * dal;
  let cap = cd > 0 && alc > zc0 - 0.05 * r && alc < r * (1 + capLen) && tc > 0 && tc < tS;
  if (!cap) {
    const tt = (r * (1 + capLen) - oal) / (Math.abs(dal) > 1e-9 ? dal : 1e-9);
    const pt0 = oe0 + tt * dx, pt1 = oe1 + tt * dy, pt2 = oe2 + tt * dz, pa = pt0 * axis[0] + pt1 * axis[1] + pt2 * axis[2];
    cap = tt > 0 && Math.hypot(pt0 - pa * axis[0], pt1 - pa * axis[1], pt2 - pa * axis[2]) < rc && tt < tS;
  }
  hit.capX = cap ? (dp0 * S.cam.right[0] + dp1 * S.cam.right[1]) : 0;
  if (!ball) { hit.kind = cap ? KIND.CAP : KIND.BG; return hit; }
  const P0 = E[0] + tS * dx, P1 = E[1] + tS * dy, P2 = E[2] + tS * dz;
  const rel0 = P0 - C[0], rel1 = P1 - C[1], rel2 = P2 - C[2], along = rel0 * axis[0] + rel1 * axis[1] + rel2 * axis[2];
  if (cap || (along > 0 && Math.hypot(rel0 - along * axis[0], rel1 - along * axis[1], rel2 - along * axis[2]) < rc)) { hit.kind = KIND.CAP; return hit; }
  let n0 = rel0 / (radii[0] * radii[0]), n1 = rel1 / (radii[1] * radii[1]), n2 = rel2 / (radii[2] * radii[2]);
  const nl = Math.hypot(n0, n1, n2); n0 /= nl; n1 /= nl; n2 /= nl;
  const dn = dx * n0 + dy * n1 + dz * n2, rx = dx - 2 * dn * n0, ry = dy - 2 * dn * n1, rz = dz - 2 * dn * n2;
  hit.rx = rx; hit.ry = ry; hit.rz = rz; hit.cosi = -dn;
  if (!(rz < -1e-6)) { hit.kind = KIND.SKY; return hit; }
  const tT = -P2 / rz;
  hit.qx = P0 + tT * rx; hit.qy = P1 + tT * ry;
  // collar wall: the cylinder of radius RING_A about the ball's vertical axis, z in [0, RING_H]
  const ox = P0 - C[0], oy = P1 - C[1], qa = rx * rx + ry * ry, qb = 2 * (ox * rx + oy * ry), qc = ox * ox + oy * oy - RING_A * RING_A;
  const qd = qb * qb - 4 * qa * qc, sq = Math.sqrt(Math.max(qd, 0)), den = 2 * Math.max(qa, 1e-12);
  const t1 = (-qb - sq) / den, tw = t1 > 1e-6 ? t1 : (-qb + sq) / den, zw = P2 + tw * rz;
  hit.kind = qd > 0 && tw > 0 && zw >= 0 && zw <= RING_H && tw < tT ? KIND.COLLAR : KIND.TABLE;
  return hit;
}
// The sight ray through view-plane point (u, v) of scene S (the plane through the ball's centre, facing the eye).
export function viewRay(S, u, v) {
  const { E, C, cam: { right, up } } = S;
  return unit([C[0] + u * right[0] + v * up[0] - E[0], C[1] + u * right[1] + v * up[1] - E[1], C[2] + u * right[2] + v * up[2] - E[2]]);
}

// The kill-test's grey render (render_view): sky 0.62, plain table 0.80, cap 0.45, collar 0.92, background 1, and
// the print's own grey on it. n x n pixels over [-half, half]^2 of the view plane, row 0 at the top.
export const GREY = { SKY: 0.62, TABLE: 0.80, CAP: 0.45, COLLAR: 0.92, BG: 1.0 };
export function renderGrey(pr, opts, n, half) {
  const S = scene(opts), img = new Float32Array(n * n), hit = {}, px = new Float32Array(pr.ch);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = -half + 2 * half * i / (n - 1), v = half - 2 * half * j / (n - 1), d = viewRay(S, u, v);
    traceRay(S, d[0], d[1], d[2], hit);
    let g;
    switch (hit.kind) {
      case KIND.BG: g = GREY.BG; break;
      case KIND.CAP: g = GREY.CAP; break;
      case KIND.SKY: g = GREY.SKY; break;
      case KIND.COLLAR: g = GREY.COLLAR; break;
      default: g = samplePrint(pr, hit.qx, hit.qy, px) ? px[0] : GREY.TABLE;
    }
    img[j * n + i] = g;
  }
  return img;
}
