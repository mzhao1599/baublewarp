// core.js against the kill-test model (test/ref/bw.py, unchanged). Same target raster in, then:
//   print:  JS inverseMap print vs the Python print, ink (< 0.5) IoU >= 0.98
//   view:   JS traceRay of the Python print vs the Python view, per perturbation, ink (< 0.3) IoU >= 0.98
//   score:  |IoU(JS view of JS print, target) - the same from Python| <= 0.02, per perturbation (the brief's bar)
// 11 items (8 kill-test greetings, "FR" for handedness, 6 cm and 10 cm x 0.7) x 15 kill-test perturbations.
// Needs python3 with numpy and Pillow, and Arial Bold (macOS) for the reference: built once into test-out/ref.
// usage: node test/parity.mjs [--json out.json]   (exit 1 on any failure)
import { readFileSync, existsSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { inverseMap, printFromMap, makeTarget, renderGrey, sampleTarget } from '../core.js';

const ROOT = new URL('..', import.meta.url).pathname, REF = ROOT + 'test-out/ref/';
if (!existsSync(REF + 'manifest.json')) execFileSync('python3', [ROOT + 'test/ref/ref.py', REF], { stdio: 'inherit' });
const man = JSON.parse(readFileSync(REF + 'manifest.json', 'utf8'));
const f32 = f => { const b = readFileSync(REF + f); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
function pgm(f) {
  const b = readFileSync(REF + f), head = b.toString('latin1', 0, 64).match(/^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  const [w, h] = [+head[1], +head[2]], px = b.subarray(head[0].length);
  return { w, h, data: Float32Array.from(px.subarray(0, w * h), x => x / 255) };
}
const iou = (a, b, ta, tb) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { const x = a[k] < ta, y = b[k] < tb; i += x && y; u += x || y; } return u ? i / u : 1; };

let fails = 0, worst = { print: 1, view: 1, score: 0 };
const rows = [];
for (const [k, it] of man.items.entries()) {
  const t = pgm(`t${k}.pgm`), target = makeTarget(t.data, t.w, t.h, 1, it.box);
  const [ny, nx] = it.shape, pyPrint = { img: f32(`p${k}.f32`), ch: 1, nx, ny, x0: it.off[0], y0: it.off[1], px: 0.5 };
  const jsPrint = printFromMap(inverseMap({ r: it.r, e: man.E, D: man.D, x0: it.off[0], y0: it.off[1], nx, ny, px: 0.5 }), target);
  const pIoU = iou(jsPrint.img, pyPrint.img, 0.5, 0.5);
  worst.print = Math.min(worst.print, pIoU);
  if (pIoU < 0.98) { fails++; console.log(`FAIL print ${it.text} r${it.r}: IoU ${pIoU.toFixed(4)}`); }
  // target ink on the view grid
  const N = man.N, half = 1.12 * it.r, tink = new Float32Array(N * N), px = [0];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const inside = sampleTarget(target, -half + 2 * half * i / (N - 1), half - 2 * half * j / (N - 1), px);
    tink[j * N + i] = inside && px[0] < 0.5 ? 0 : 1;
  }
  for (const [cn, c] of Object.entries(it.cases)) {
    const p = c.p, opts = { r: it.r + (p.dr || 0), e: man.E + (p.de || 0), D: p.D || man.D, az: p.az || 0, place: p.place || [0, 0], oblate: p.obl || 1, capTilt: p.cap || 0 };
    const vIoU = iou(renderGrey(pyPrint, opts, N, half), f32(`v${k}_${cn}.f32`), 0.3, 0.3);
    const js = iou(renderGrey(jsPrint, opts, N, half), tink, 0.3, 0.5), d = Math.abs(js - c.iou_raw);
    worst.view = Math.min(worst.view, vIoU); worst.score = Math.max(worst.score, d);
    rows.push({ text: it.text, r: it.r, shrink: it.shrink, case: cn, printIoU: +pIoU.toFixed(4), viewIoU: +vIoU.toFixed(4), iouJs: +js.toFixed(4), iouPy: +c.iou_raw.toFixed(4) });
    if (vIoU < 0.98 || d > 0.02) { fails++; console.log(`FAIL ${it.text} r${it.r} ${cn}: view IoU ${vIoU.toFixed(4)}, score js ${js.toFixed(3)} py ${c.iou_raw.toFixed(3)}`); }
  }
  console.log(`ok   ${it.text.padEnd(10)} r${it.r} x${it.shrink}: print IoU ${pIoU.toFixed(4)}`);
}
console.log(`worst: print IoU ${worst.print.toFixed(4)}, view IoU ${worst.view.toFixed(4)}, |score diff| ${worst.score.toFixed(4)} over ${rows.length} views`);
const j = process.argv.indexOf('--json');
if (j > 0) writeFileSync(process.argv[j + 1], JSON.stringify({ worst, rows }, null, 1));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
