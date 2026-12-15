// The shipped page in headless Chrome (real fonts, canvas, CompressionStream), then checks in node:
//   ocr     the 300 dpi sheet as the PDF makes it, traced back through the ball (kill-test grey renderer) at the
//           kill-test's perturbations, read by Apple Vision OCR (test/ocr.swift); plus one pretty preview
//   fuzz    300 random greetings (emoji, RTL, combining, control characters, too long) x random size and paper:
//           no throw, refusals clean ("long" or "empty"), accepted ones leave ink in the footprint
//   share   the #fragment round-trips; malformed fragments never throw
//   scale   the PDF (A4, Letter) parsed and inflated: page size, image placed at 300 dpi, the 100 mm bar measures
//           100 mm, the collar ring 24 mm; the PNG carries 300 dpi
//   load    the page at 375 and 1280 px: no errors, preview drawn
// Needs Google Chrome, python3 (tools/serve.py) and macOS (Vision). usage: node test/browser.mjs [port] [--og]
//   --og: also write og.png (1200 x 630) from the page's ?og mode
import { spawn, execFileSync } from 'child_process';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { inflateSync } from 'zlib';
import { launch } from './chrome.mjs';

const ROOT = new URL('..', import.meta.url).pathname, OUT = ROOT + 'test-out/browser/';
const port = +process.argv.find(a => /^\d+$/.test(a)) || 8853, BASE = `http://127.0.0.1:${port}/`;
mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; return c; };
const report = {};

const server = spawn('python3', [ROOT + 'tools/serve.py', String(port), ROOT], { stdio: 'ignore' });
const cleanup = [() => server.kill()];
process.on('exit', () => cleanup.forEach(f => { try { f(); } catch { } }));
await new Promise(r => setTimeout(r, 600));

// ---- load at 375 and 1280
for (const [w, h, mobile] of [[375, 812, true], [1280, 900, false]]) {
  const b = await launch(BASE + '#t=MERRY%20XMAS&d=7&p=a4&b=silver', { width: w, height: h, mobile });
  cleanup.push(() => b.close?.());
  await new Promise(r => setTimeout(r, 1500));
  const st = await b.eval(`(() => { const c = document.getElementById('view'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0; for (let i = 0; i < d.length; i += 4) lit += d[i] + d[i + 1] + d[i + 2] > 60;
    return { title: document.title, fit: document.getElementById('fitMsg').textContent, lit: lit / (d.length / 4), cw: c.clientWidth, sw: document.documentElement.scrollWidth }; })()`);
  ok(st.title.startsWith('baublewarp') && /Fits/.test(st.fit) && st.lit > 0.5 && b.errors.length === 0, `load ${w}px: ${st.fit} preview ${st.cw}px wide, ${(st.lit * 100).toFixed(0)}% drawn, errors ${b.errors.length}`);
  ok(st.sw <= w, `load ${w}px: no sideways scroll (page ${st.sw}px)`);
  await b.shot(`${OUT}page-${w}.png`);
  await b.close();
}

const b = await launch(BASE, { width: 1280, height: 900 });
cleanup.push(() => b.close?.());
await new Promise(r => setTimeout(r, 800));
const imp = `await import('${BASE}test/cases.js')`;

// ---- OCR
const t0 = Date.now();
const cases = await b.eval(`(async () => (${imp}).ocrCases())()`);
const pretty = await b.eval(`(async () => [(${imp}).prettyCase('MERRY XMAS', 'silver'), (${imp}).prettyCase('TO ANNA', 'red'), (${imp}).prettyCase('JOY', 'gold')])()`);
const files = cases.filter(c => c.png).map((c, i) => { const f = `${OUT}v${i}.png`; writeFileSync(f, Buffer.from(c.png.split(',')[1], 'base64')); c.file = f; delete c.png; return f; });
pretty.forEach((p, i) => { const f = `${OUT}pretty${i}.png`; writeFileSync(f, Buffer.from(p.split(',')[1], 'base64')); files.push(f); });
const OCR = ROOT + 'test-out/ocr';
if (!existsSync(OCR)) execFileSync('swiftc', ['-O', ROOT + 'test/ocr.swift', '-o', OCR]);
const read = {};
for (let i = 0; i < files.length; i += 150)
  for (const line of execFileSync(OCR, files.slice(i, i + 150), { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n')) { const [f, t = ''] = line.split('\t'); read[f] = t; }
const HOMO = { 'Н': 'H', 'М': 'M', 'О': 'O', 'А': 'A', 'Е': 'E', 'Т': 'T', 'Р': 'P', 'С': 'C', 'Х': 'X', 'В': 'B', 'К': 'K', 'У': 'Y', 'І': 'I' };
const norm = s => s.toUpperCase().replace(/\s+/g, '').replace(/./g, ch => HOMO[ch] || ch);
const groups = {};
for (const c of cases.filter(c => c.file)) {
  c.read = read[c.file] || ''; c.exact = norm(c.read) === norm(c.text);
  const g = c.d === 70 ? c.cond : `${c.d / 10}cm ${c.paper} (x${c.shrink}) ${c.cond}`;
  (groups[g] ||= []).push(c.exact);
}
const all = cases.filter(c => c.file), inSpec = all.filter(c => c.d === 70 && !/table level/.test(c.cond));
const rate = a => a.filter(c => c.exact).length / a.length;
console.log(`ocr: ${all.length} views in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
for (const [g, v] of Object.entries(groups)) console.log(`     ${g.padEnd(34)} ${v.filter(Boolean).length}/${v.length}`);
const misses = all.filter(c => !c.exact).map(c => `${c.text} @ ${c.d / 10}cm ${c.paper} ${c.cond}: "${c.read}"`);
console.log('     misses: ' + (misses.join('; ') || 'none'));
ok(rate(inSpec) >= 0.9, `ocr: 7 cm in-spec views read exactly ${(rate(inSpec) * 100).toFixed(1)}% (kill-test Python: 94.0%)`);
ok(rate(all.filter(c => c.cond === 'nominal')) >= 0.9, `ocr: nominal views read ${(rate(all.filter(c => c.cond === 'nominal')) * 100).toFixed(0)}%`);
const pr = ['MERRY XMAS', 'TO ANNA', 'JOY'].map((t, i) => [t, read[`${OUT}pretty${i}.png`] || '']);
ok(pr.filter(([t, r]) => norm(r) === norm(t)).length >= 2, `ocr: the page's own preview reads ${pr.map(([t, r]) => `${t} -> "${r}"`).join(', ')}`);
report.ocr = { views: all.length, exactInSpec7cm: rate(inSpec), exactAll: rate(all), groups: Object.fromEntries(Object.entries(groups).map(([g, v]) => [g, `${v.filter(Boolean).length}/${v.length}`])), misses, pretty: pr };

// ---- fuzz
const fz = await b.eval(`(async () => (${imp}).fuzz(300, 7))()`);
ok(fz.errors.length === 0, `fuzz: ${fz.n} random greetings, ${fz.errors.length} crashes ${fz.errors.slice(0, 2).map(e => JSON.stringify(e)).join(' ')}`);
ok(fz.badRefusal.length === 0, `fuzz: refusals clean (accepted ${fz.accepted}, too long ${fz.refusedLong}, empty ${fz.refusedEmpty}); bad: ${JSON.stringify(fz.badRefusal.slice(0, 3))}`);
ok(fz.noInk.length === 0, `fuzz: every accepted greeting leaves ink on the sheet (${fz.noInk.length} without: ${JSON.stringify(fz.noInk.slice(0, 3))})`);
const limits = await b.eval(`(async () => { const m = ${imp}; return ['MERRY XMAS', 'NOEL 2026', 'HAPPY 2027', 'HAPPY HOLIDAYS', 'MERRY CHRISTMAS', 'WWWWWWWWWW', 'IIIIIIIIIIIIII', 'TO ANNA & JO'].map(t => { const s = m.sheetFor(t, 70, 'a4', 1); return [t, s.fit.ok, s.fit.size]; }); })()`);
console.log('     limits: ' + limits.map(([t, o, s]) => `${t} ${o ? 'ok' : 'refused'} (${s.toFixed(0)} px)`).join(', '));
ok(limits[0][1] && limits[1][1] && !limits[4][1], 'fuzz: MERRY XMAS and NOEL 2026 fit; MERRY CHRISTMAS is refused');
const fonts = await b.eval(`(async () => (${imp}).fontChecks())()`);
for (const [font, r] of Object.entries(fonts))
  ok(r['MERRY XMAS'] && r['NOEL 2026'] && !r['MERRY CHRISTMAS'] && !r['HAPPY HOLIDAYS'], `cap in ${font}: ${Object.entries(r).map(([t, o]) => `${t} ${o ? 'fits' : 'refused'}`).join(', ')}`);
report.fonts = fonts;
report.fuzz = { n: fz.n, accepted: fz.accepted, refusedLong: fz.refusedLong, refusedEmpty: fz.refusedEmpty, crashes: fz.errors.length, limits };

// ---- bw2 fixes in the page
const bw = await b.eval(`(async () => (${imp}).bw2Checks())()`);
report.bw2 = bw;
ok(Object.values(bw.clean).every(Boolean), `R4 clean(): ${JSON.stringify(bw.clean)}`);
ok(Object.values(bw.photoScale).every(Boolean), `R6 photoScale: ${JSON.stringify(bw.photoScale)}`);
ok(/too small/.test(bw.photo.tiny) && /too small/.test(bw.photo.small99) && bw.photo.min100 === 'ok' && /isn.t a picture/.test(bw.photo.notPicture) && bw.photo.big === 'ok', `R6 photos: ${JSON.stringify(bw.photo)}`);
ok(bw.arc.every(a => a.inWin === 0 && a.onCircle > 100), `R8 size circle: guide pixels in the greeting window ${bw.arc.map(a => `${a.d / 10}${a.paper[0]}:${a.inWin}/${a.onCircle}`).join(' ')}`);
ok(bw.eye.every((e, i, a) => e.line === 50 && e.along === 43 && e.up >= 27 && e.up <= 31 && (!i || e.up >= a[i - 1].up)), `R5 eye spots: ${JSON.stringify(bw.eye)}`);

// ---- share
const sh = await b.eval(`(async () => (${imp}).shareChecks())()`);
ok(sh.length === 0, `share: fragments round-trip, malformed ones are safe ${JSON.stringify(sh).slice(0, 200)}`);

// ---- print scale
const fl = await b.eval(`(async () => (${imp}).files())()`);
report.scale = {};
for (const [paper, f] of Object.entries(fl)) {
  const pdf = Buffer.from(f.pdf, 'base64'), txt = pdf.toString('latin1');
  writeFileSync(`${OUT}sheet-${paper}.pdf`, pdf); writeFileSync(`${OUT}sheet-${paper}.png`, Buffer.from(f.png, 'base64'));
  ok(/\/Type \/Catalog[^>]*\/ViewerPreferences << \/PrintScaling \/None >>/.test(txt) && txt.startsWith('%PDF-1.6'), `scale ${paper}: PDF asks viewers for Actual size (PrintScaling None)`);
  const mb = txt.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/).slice(1).map(Number);
  const cm = txt.match(/q ([\d.]+) 0 0 ([\d.]+) 0 ([\d.-]+) cm/).slice(1).map(Number);
  const [, W, H] = txt.match(/\/Width (\d+) \/Height (\d+)/).map(Number), filt = txt.match(/\/Filter \/(\w+)/)[1];
  const mmPt = 72 / 25.4, wantPt = [f.paper.w * mmPt, f.paper.h * mmPt];
  ok(Math.abs(mb[0] - wantPt[0]) < 0.01 && Math.abs(mb[1] - wantPt[1]) < 0.01, `scale ${paper}: page ${(mb[0] / mmPt).toFixed(2)} x ${(mb[1] / mmPt).toFixed(2)} mm`);
  const ptPerPx = cm[0] / W;
  ok(Math.abs(ptPerPx - 72 / 300) < 1e-6 && Math.abs(cm[1] / H - 72 / 300) < 1e-6 && Math.abs(cm[2] + cm[1] - mb[1]) < 0.01, `scale ${paper}: image ${W} x ${H} px at exactly 300 dpi, top-left`);
  const s0 = txt.indexOf('stream\n', txt.indexOf('/Subtype /Image')) + 7, len = +txt.match(/\/Subtype \/Image[^>]*\/Length (\d+)/)[1];
  if (!ok(filt === 'FlateDecode', `scale ${paper}: lossless image (${filt})`)) continue;
  const rgb = inflateSync(pdf.subarray(s0, s0 + len));
  const dark = (i, j) => { const o = (j * W + i) * 3; return rgb[o] + rgb[o + 1] + rgb[o + 2] < 200; };
  const red = (i, j) => { const o = (j * W + i) * 3; return rgb[o] > 120 && rgb[o + 1] < 110 && rgb[o + 2] < 110; };
  const mmPx = pt => pt * ptPerPx / mmPt;   // px -> mm on paper
  // scale bar: the longest dark horizontal run in the top band (6 to 30 mm)
  let bar = 0;
  for (let j = Math.round(6 / mmPx(1)); j < Math.round(30 / mmPx(1)); j++) { let run = 0; for (let i = 0; i < W; i++) { run = dark(i, j) ? run + 1 : 0; if (run > bar) bar = run; } }
  const barMm = mmPx(bar);
  ok(Math.abs(barMm - 100) <= 0.2, `scale ${paper}: the scale bar measures ${barMm.toFixed(2)} mm (want 100 +- 0.2)`);
  // collar ring: red pixels along the row through the ball's centre, within 15 mm of it
  const ci = Math.round(f.ball[0] / mmPx(1)), cj = Math.round(f.ball[1] / mmPx(1)), reach = Math.round(15 / mmPx(1));
  let lo = null, hi = null;
  for (let i = ci - reach; i <= ci + reach; i++) if (red(i, cj)) { lo ??= i; hi = i; }
  const ringMm = lo == null ? 0 : mmPx(hi - lo + 1);
  ok(Math.abs(ringMm - 24.35) <= 0.3, `scale ${paper}: collar ring outer diameter ${ringMm.toFixed(2)} mm (24 mm + line)`);
  const png = Buffer.from(f.png, 'base64'), at = png.indexOf('pHYs');
  ok(at > 0 && png.readUInt32BE(at + 4) === 11811 && png[at + 12] === 1, `scale ${paper}: PNG says 300 dpi (${at > 0 ? png.readUInt32BE(at + 4) : 'none'} px/m)`);
  report.scale[paper] = { pageMm: [mb[0] / mmPt, mb[1] / mmPt], imagePx: [W, H], dpi: 72 / ptPerPx, barMm, ringMm, pdfBytes: pdf.length };
}
await b.close();

// ---- og card from the page itself
if (process.argv.includes('--og')) {
  const o = await launch(BASE + '?og#t=MERRY%20XMAS&d=7&p=a4&b=silver', { width: 1200, height: 630 });
  cleanup.push(() => o.close());
  for (let i = 0; i < 100 && !(await o.eval('document.documentElement.dataset.ready')); i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 300));
  await o.shot(ROOT + 'og.png', { x: 0, y: 0, width: 1200, height: 630 });
  console.log('og.png written');
  await o.close();
}
writeFileSync(OUT + 'report.json', JSON.stringify(report, null, 1));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
