// Page wiring: greeting or photo -> sheet layout -> warped print -> live ray-traced preview, PDF / PNG, share link.
import { SIZES, DESIGN } from './core.js';
import { PAPERS, layout, footMap, warp, drawSheet } from './sheet.js';
import { textTarget, photoTarget, clean, graphemes } from './target.js';
import { renderPretty, TINTS } from './view.js';
import { makePdf, pngDpi } from './pdf.js';
import { encodeState, decodeState } from './share.js';
import { SITE_URL } from './config.js';

const $ = id => document.getElementById(id);
const PREVIEW_K = 4;                 // page raster for the preview: 4 px per mm
const PRINT_DPI = 300;
const OG = new URLSearchParams(location.search).has('og');

const usLike = /^en-(US|CA)|^es-(US|MX)|^fr-CA/i.test(navigator.language || '');
const S = Object.assign({ text: 'MERRY XMAS', d: 70, paper: usLike ? 'letter' : 'a4', tint: 'silver' }, decodeState(location.hash));
let photo = null;                    // { target, name } when a photo is in use
let eye = { e: DESIGN.e, az: 0 }, frame = 'close', dragging = false;

// ---- caches: layout per (size, paper, kind), exact map per layout
const layouts = new Map(), maps = new Map();
const kind = () => (photo ? 'photo' : 'text');
function getLayout() {
  const key = `${S.d}|${S.paper}|${kind()}`;
  if (!layouts.has(key)) layouts.set(key, layout(S.d, S.paper, kind()));
  return layouts.get(key);
}
function getMap(L) {
  const key = `${L.d}|${L.paper.key}|${L.kind}|${L.shrink}`;
  if (!maps.has(key)) maps.set(key, footMap(L));
  return maps.get(key);
}

// ---- the current picture: a target factory, or the reason there is none
function current() {
  if (photo) return { make: photo.target };
  const t = textTarget(S.text);
  return t.fit.ok ? { make: t.target, fit: t.fit } : { fit: t.fit };
}
const label = () => (photo ? 'photo' : clean(S.text)) + `  ·  ${S.d / 10} cm ball`;

function pageCanvas(L, k, tgt) {
  const c = document.createElement('canvas');
  c.width = Math.round(L.paper.w * k); c.height = Math.round(L.paper.h * k);
  const warped = tgt ? warp(L, getMap(L), tgt, k) : null;
  drawSheet(c.getContext('2d'), L, k, warped, { site: SITE_URL, label: tgt ? label() : '' });
  return c;
}

// ---- preview
let page = null;          // { data, w, h, k, ball } of the current sheet, for the trace
function rebuild() {
  const L = getLayout(), cur = current();
  showFit(cur.fit, L);
  const tgt = cur.make ? cur.make(L.box) : null;
  const pc = pageCanvas(L, PREVIEW_K, tgt);
  const sh = $('sheet');
  sh.width = pc.width / 2; sh.height = pc.height / 2;
  sh.getContext('2d').drawImage(pc, 0, 0, sh.width, sh.height);
  page = { data: pc.getContext('2d').getImageData(0, 0, pc.width, pc.height).data, w: pc.width, h: pc.height, k: PREVIEW_K, ball: L.ball };
  $('pdfBtn').disabled = $('pngBtn').disabled = !tgt;
  $('sizeNote').textContent = L.shrink < 1
    ? `On ${L.paper.name} a ${S.d / 10} cm ball gets a picture ${Math.round(L.shrink * 100)}% of full size, so the sheet fits.` : '';
  draw();
  if (!OG) history.replaceState(null, '', location.pathname + location.search + encodeState({ text: photo ? '' : clean(S.text), d: S.d, paper: S.paper, tint: S.tint }));
}

let pending = 0;
function draw() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    if (!page) return;
    const c = $('view'), box = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2.5);
    const cap = dragging ? 380 : 900, scale = Math.min(1, cap / Math.max(1, box.width * dpr));
    const w = Math.max(64, Math.round(box.width * dpr * scale)), h = Math.max(64, Math.round(box.height * dpr * scale));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), r = S.d / 2;
    const fr = frame === 'close' ? { cu: 0, cv: 0.06 * r, half: 1.36 * r } : { cu: 0, cv: -2.05 * r, half: 3.3 * r };
    renderPretty(img.data, w, h, { r, e: eye.e, az: eye.az }, page, S.tint, fr, !dragging && w * h < 420000 ? 2 : 1);
    ctx.putImageData(img, 0, 0);
    const side = Math.abs(eye.az) < 0.5 ? 'straight on' : `${Math.abs(Math.round(eye.az))}° to the ${eye.az > 0 ? 'right' : 'left'}`;
    $('eyeTag').textContent = `Eye ${Math.round(eye.e)}° up, ${side}`;
    $('resetEye').hidden = Math.abs(eye.e - DESIGN.e) < 0.5 && Math.abs(eye.az) < 0.5;
    if (OG) document.documentElement.dataset.ready = '1';
  });
}

function showFit(fit, L) {
  const m = $('fitMsg'), n = graphemes(clean(S.text));
  $('count').textContent = photo ? '' : `${n} letter${n === 1 ? '' : 's'}`;
  if (photo) { m.textContent = ''; return; }
  m.className = fit && !fit.ok ? 'warn' : '';
  m.textContent = !fit || fit.ok ? `Fits the ${S.d / 10} cm ball. Short greetings read best: about 10 letters at most.`
    : fit.why === 'empty' ? 'Type a greeting (letters, numbers, a name).'
    : 'Too long to read in the ball. Keep it to about 10 letters (spaces count), e.g. "MERRY XMAS" or a name.';
}

// ---- controls
function chips(el, items, get, set) {
  el.replaceChildren(...items.map(([v, text, swatch]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    if (swatch) b.style.setProperty('--sw', swatch);
    b.setAttribute('aria-pressed', String(get() === v));
    b.onclick = () => { set(v); for (const x of el.children) x.setAttribute('aria-pressed', String(x === b)); };
    return b;
  }));
}
chips($('sizes'), SIZES.map(d => [d, `${d / 10} cm`]), () => S.d, v => { S.d = v; rebuild(); });
chips($('papers'), Object.values(PAPERS).map(p => [p.key, p.name]), () => S.paper, v => { S.paper = v; rebuild(); });
chips($('tints'), Object.entries(TINTS).map(([k, t]) => [k, t.name, `rgb(${t.rgb.map(x => Math.round(x * 230))})`]), () => S.tint, v => { S.tint = v; rebuild(); });

const msg = $('msg');
msg.value = clean(S.text);
let typing = 0;
msg.addEventListener('input', () => { S.text = msg.value; clearTimeout(typing); typing = setTimeout(rebuild, 60); });

$('photoBtn').onclick = () => $('photo').click();
$('photo').onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  setStatus('Reading the photo…');
  try { photo = { target: (await photoTarget(f)).target }; setStatus(''); }
  catch (err) { setStatus(err.message || 'That picture could not be read.'); return; }
  setMode(); rebuild();
};
$('textBtn').onclick = () => { photo = null; setMode(); rebuild(); };
function setMode() {
  $('textRow').hidden = !!photo; $('textBtn').hidden = !photo; $('photoBtn').hidden = !!photo; $('photoNote').hidden = !photo;
}

$('frameBtn').onclick = () => {
  frame = frame === 'close' ? 'sheet' : 'close';
  $('frameBtn').textContent = frame === 'close' ? 'See the whole sheet' : 'Close-up of the ball';
  $('viewWrap').classList.toggle('tall', frame === 'sheet');
  draw();
};
$('resetEye').onclick = () => { eye = { e: DESIGN.e, az: 0 }; draw(); };

// drag the preview to move the eye: sideways turns around the ball, up/down raises or lowers the eye
const view = $('view');
let start = null;
view.addEventListener('pointerdown', e => { if (e.button) return; start = { x: e.clientX, y: e.clientY, ...eye }; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', e => {
  if (!start) return;
  dragging = true;
  const k = 60 / Math.max(200, view.clientWidth);
  eye = { az: Math.max(-35, Math.min(35, start.az - (e.clientX - start.x) * k)), e: Math.max(5, Math.min(65, start.e + (e.clientY - start.y) * k)) };
  draw();
});
const end = () => { if (start) { start = null; dragging = false; draw(); } };
view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);
view.addEventListener('dblclick', () => $('resetEye').click());
addEventListener('resize', draw);

// ---- files
function setStatus(s) { $('status').textContent = s; }
function slug() { return (photo ? 'photo' : clean(S.text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'greeting').slice(0, 30); }
function save(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function printCanvas() {
  const L = getLayout(), cur = current();
  if (!cur.make) throw new Error('Nothing to print yet.');
  return { L, canvas: pageCanvas(L, PRINT_DPI / 25.4, cur.make(L.box)) };
}
async function busy(btn, job) {
  btn.disabled = true; setStatus('Making the file…');
  await new Promise(r => setTimeout(r, 20));
  try { await job(); } catch (err) { console.error(err); setStatus(err.message || 'Could not make the file.'); } finally { btn.disabled = false; }
}
$('pdfBtn').onclick = () => busy($('pdfBtn'), async () => {
  const { L, canvas } = await printCanvas();
  save(await makePdf(canvas, L.paper, PRINT_DPI), `baublewarp-${slug()}-${S.d / 10}cm-${L.paper.key}.pdf`);
  setStatus(`PDF ready. Print it at 100% ("Actual size") on ${L.paper.name}, then check the 100 mm bar with a ruler.`);
});
$('pngBtn').onclick = () => busy($('pngBtn'), async () => {
  const { L, canvas } = await printCanvas();
  const png = new Uint8Array(await (await new Promise(r => canvas.toBlob(r, 'image/png'))).arrayBuffer());
  save(new Blob([pngDpi(png, PRINT_DPI)], { type: 'image/png' }), `baublewarp-${slug()}-${S.d / 10}cm-${L.paper.key}.png`);
  setStatus(`PNG ready (${PRINT_DPI} dpi). Print at 100% on ${L.paper.name}; the PDF is the safer choice.`);
});
$('shareBtn').onclick = async () => {
  const url = location.origin + location.pathname + encodeState({ text: photo ? '' : clean(S.text), d: S.d, paper: S.paper, tint: S.tint });
  const note = photo ? ' (a photo can’t travel in a link: it opens with text)' : '';
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'baublewarp', text: 'Print this, stand a shiny bauble on it, and read the ball.', url }); return; }
    await navigator.clipboard.writeText(url); setStatus('Link copied' + note + '.');
  } catch (err) { if (err?.name !== 'AbortError') setStatus('Copy this link' + note + ': ' + url); }
};
addEventListener('hashchange', () => {   // a pasted link opened on this page
  const s = decodeState(location.hash);
  if (s.text != null) { S.text = s.text; msg.value = clean(S.text); photo = null; setMode(); }
  Object.assign(S, { d: s.d ?? S.d, paper: s.paper ?? S.paper, tint: s.tint ?? S.tint });
  for (const [id, v] of [['sizes', `${S.d / 10} cm`], ['papers', PAPERS[S.paper].name], ['tints', TINTS[S.tint].name]])
    for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.textContent === v));
  rebuild();
});
if (OG) document.documentElement.classList.add('og');
setMode();
rebuild();
// for tests and the og card: the current layout and the print canvas
window.baublewarp = { S, getLayout, printCanvas, get eye() { return eye; }, set eye(v) { eye = v; draw(); } };
