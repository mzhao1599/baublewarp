// Page wiring: greeting or photo -> sheet layout -> warped print -> live ray-traced preview, PDF / PNG, share link.
import { SIZES, DESIGN } from './core.js';
import { PAPERS, eyeSpot, layout, pageCanvas, pagePixels } from './sheet.js';
import { textTarget, photoTarget, clean, graphemes } from './target.js';
import { renderPretty, TINTS } from './view.js';
import { makePdf, pngDpi } from './pdf.js';
import { encodeState, decodeState } from './share.js';
import { SITE_URL } from './config.js';
import { saveFile } from './save.js';

const $ = id => document.getElementById(id);
const PREVIEW_K = 4;                 // page raster for the preview: 4 px per mm
const PRINT_DPI = 300;
const OG = new URLSearchParams(location.search).has('og');

const usLike = /^en-(US|CA)|^es-(US|MX)|^fr-CA/i.test(navigator.language || '');
const S = Object.assign({ text: 'MERRY XMAS', d: 70, paper: usLike ? 'letter' : 'a4', tint: 'silver' }, decodeState(location.hash));
let photo = null;                    // the photo's target factory (box -> target) when a photo is in use
let eye = { e: DESIGN.e, az: 0 }, frame = 'close', dragging = false;

const getLayout = () => layout(S.d, S.paper, photo ? 'photo' : 'text');   // cached in sheet.js

// ---- the current picture: a target factory (make) or the reason there is none (fit); text rasters memoised
let lastText = null, lastT = null;
function current() {
  if (photo) return { make: photo };
  if (clean(S.text) !== lastText) { lastText = clean(S.text); lastT = textTarget(S.text); }
  return { make: lastT.fit.ok ? lastT.target : null, fit: lastT.fit };
}
const label = () => (photo ? 'photo' : clean(S.text)) + `  \u00b7  ${S.d / 10} cm ball`;
const page = (L, k, tgt) => pageCanvas(L, k, tgt, { site: SITE_URL, label: tgt ? label() : '' });
const shareHash = () => encodeState({ text: clean(S.text), d: S.d, paper: S.paper, tint: S.tint });
const saveHash = () => { if (!OG) history.replaceState(null, '', location.pathname + location.search + shareHash()); };

// ---- preview
let pixels = null;        // { data, w, h, k, ball } of the current sheet, for the trace
function rebuild() {
  const L = getLayout(), cur = current();
  const tgt = L.fits && cur.make ? cur.make(L.box) : null;
  showFit(cur.fit, L);
  const spot = eyeSpot(S.d); $('eyeUpCm').textContent = spot.up; $('eyeAlong').textContent = spot.along;
  const pc = page(L, PREVIEW_K, tgt), sh = $('sheet');
  sh.width = pc.width / 2; sh.height = pc.height / 2;
  sh.getContext('2d').drawImage(pc, 0, 0, sh.width, sh.height);
  pixels = pagePixels(pc, L, PREVIEW_K);
  $('pdfBtn').disabled = $('pngBtn').disabled = !tgt;
  $('sizeNote').textContent = !L.fits ? `A ${S.d / 10} cm ball doesn't fit on ${L.paper.name}.`
    : L.shrink < 1 ? `On ${L.paper.name} a ${S.d / 10} cm ball gets a picture ${Math.round(L.shrink * 100)}% of full size, so the sheet fits.` : '';
  draw();
  saveHash();
}

let pending = 0, img = null;
function draw() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    if (!pixels) return;
    const c = $('view'), box = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2.5);
    const cap = dragging ? 380 : 900, scale = Math.min(1, cap / Math.max(1, box.width * dpr));
    const w = Math.max(64, Math.round(box.width * dpr * scale)), h = Math.max(64, Math.round(box.height * dpr * scale));
    const ctx = c.getContext('2d'), r = S.d / 2;
    if (c.width !== w || c.height !== h || !img) { c.width = w; c.height = h; img = ctx.createImageData(w, h); }
    const fr = OG ? { cu: 0, cv: -1.3 * r, half: 2.65 * r }   // the card: the ball and the warped words on the paper
      : frame === 'close' ? { cu: 0, cv: 0.06 * r, half: 1.36 * r } : { cu: 0, cv: -2.05 * r, half: 3.3 * r };
    renderPretty(img.data, w, h, { r, e: eye.e, az: eye.az }, pixels, S.tint, fr, !dragging && w * h < 420000 ? 2 : 1);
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
  m.className = fit.ok ? '' : 'warn';
  m.textContent = fit.ok ? `Fits the ${S.d / 10} cm ball. Short greetings read best: about 10 letters at most.`
    : fit.why === 'empty' ? 'Type a greeting (letters, numbers, a name).'
    : 'Too long to read in the ball. Keep it to about 10 letters (spaces count), e.g. "MERRY XMAS" or a name.';
}

// ---- controls
// a row of toggle buttons; returns sync(), which presses the button matching get()
function chips(el, items, get, set) {
  const sync = () => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(get()))); };
  el.replaceChildren(...items.map(([v, text, swatch]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    b.dataset.v = v;
    if (swatch) b.style.setProperty('--sw', swatch);
    b.onclick = () => { set(v); sync(); };
    return b;
  }));
  sync();
  return sync;
}
const syncs = [
  chips($('sizes'), SIZES.map(d => [d, `${d / 10} cm`]), () => S.d, v => { S.d = v; rebuild(); }),
  chips($('papers'), Object.values(PAPERS).map(p => [p.key, p.name]), () => S.paper, v => { S.paper = v; rebuild(); }),
  chips($('tints'), Object.entries(TINTS).map(([k, t]) => [k, t.name, `rgb(${t.rgb.map(x => Math.round(x * 230))})`]), () => S.tint, v => { S.tint = v; draw(); saveHash(); }),
];

const msg = $('msg');
msg.value = clean(S.text);
let typing = 0;
msg.addEventListener('input', () => { S.text = msg.value; clearTimeout(typing); typing = setTimeout(rebuild, 60); });

$('photoBtn').onclick = () => $('photo').click();
$('photo').onchange = async e => {
  const f = e.target.files?.[0]; e.target.value = '';
  if (!f) return;
  setStatus('Reading the photo…');
  try { photo = await photoTarget(f); setStatus(''); }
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
// On a touch screen the picture has touch-action: pan-y, so a vertical swipe scrolls the page (the browser then sends
// pointercancel) and only a sideways drag turns the eye; the Higher / Lower buttons raise and lower it.
view.addEventListener('pointerdown', e => { if (e.button) return; start = { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', ...eye }; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', e => {
  if (!start) return;
  const dx = e.clientX - start.x, dy = e.clientY - start.y;
  if (start.touch && !dragging && Math.abs(dx) < 10) return;   // not yet a sideways drag: leave the eye alone
  dragging = true;
  const k = 60 / Math.max(200, view.clientWidth);
  eye = { az: Math.max(-35, Math.min(35, start.az - dx * k)), e: start.touch ? start.e : Math.max(5, Math.min(65, start.e + dy * k)) };
  draw();
});
const end = () => { if (start) { start = null; dragging = false; draw(); } };
view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);
const stepEye = d => () => { eye = { ...eye, e: Math.max(5, Math.min(65, eye.e + d)) }; draw(); };
if (matchMedia('(pointer: coarse)').matches) $('viewHint').textContent = $('viewHint').textContent.replace('Drag the picture to look from higher, lower or the side.', 'Drag sideways to look from the side; the arrows change the height. Swipe up or down to scroll the page.');
$('eyeUp').onclick = stepEye(5); $('eyeDown').onclick = stepEye(-5);
view.addEventListener('dblclick', () => $('resetEye').click());
addEventListener('resize', draw);

// ---- files
function setStatus(s) { $('status').textContent = s; }
function slug() { return (photo ? 'photo' : clean(S.text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'greeting').slice(0, 30); }
async function printCanvas() {
  const L = getLayout(), cur = current();
  if (!cur.make || !L.fits) throw new Error('Nothing to print yet.');
  return { L, canvas: page(L, PRINT_DPI / 25.4, cur.make(L.box)) };
}
async function busy(btn, job) {
  btn.disabled = true; setStatus('Making the file…');
  await new Promise(r => setTimeout(r, 20));
  try { await job(); } catch (err) { console.error(err); setStatus(err.message || 'Could not make the file.'); } finally { btn.disabled = false; }
}
$('pdfBtn').onclick = () => busy($('pdfBtn'), async () => {
  const { L, canvas } = await printCanvas();
  saveFile(await makePdf(canvas, L.paper, PRINT_DPI), `baublewarp-${slug()}-${S.d / 10}cm-${L.paper.key}.pdf`);
  setStatus(`PDF ready. Print it at 100% ("Actual size") on ${L.paper.name}, then check the 100 mm bar with a ruler. If it reads about 97 mm it usually still works.`);
});
$('pngBtn').onclick = () => busy($('pngBtn'), async () => {
  const { L, canvas } = await printCanvas();
  const png = new Uint8Array(await (await new Promise(r => canvas.toBlob(r, 'image/png'))).arrayBuffer());
  saveFile(new Blob([pngDpi(png, PRINT_DPI)], { type: 'image/png' }), `baublewarp-${slug()}-${S.d / 10}cm-${L.paper.key}.png`);
  setStatus(`PNG ready (${PRINT_DPI} dpi). Print at 100% on ${L.paper.name}; the PDF is the safer choice.`);
});
$('shareBtn').onclick = async () => {
  const url = location.origin + location.pathname + shareHash();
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
  syncs.forEach(f => f());
  rebuild();
});
if (OG) document.documentElement.classList.add('og');
// once the first picture is up, lay out the other sizes in idle time so a size click is quick
const warm = (i = 0) => { if (i < SIZES.length) { layout(SIZES[i], S.paper, 'text'); (self.requestIdleCallback || setTimeout)(() => warm(i + 1)); } };
setTimeout(() => warm(), 1500);
setMode();
rebuild();
// for tests and the og card: the current layout and the print canvas
window.baublewarp = { S, getLayout, printCanvas, get eye() { return eye; }, set eye(v) { eye = v; draw(); } };
