// True-scale files. A one-page PDF holding the page raster at its own physical size (pixels x 72 / dpi points),
// top-left on a page of exactly A4 or US Letter, and a PNG that carries its dpi (pHYs), for printing at 100%.
// buildPdf and pngDpi are pure (node tests read them back); makePdf needs a canvas.

const enc = s => new TextEncoder().encode(s);
// One page, one image. img: { w, h, dpi, bytes, filter: 'FlateDecode' (zlib RGB) | 'DCTDecode' (JPEG) }.
// pagePt: [width, height] in points. Returns Uint8Array.
export function buildPdf(img, pagePt) {
  const W = +(img.w * 72 / img.dpi).toFixed(4), H = +(img.h * 72 / img.dpi).toFixed(4);
  const content = `q ${W} 0 0 ${H} 0 ${+(pagePt[1] - H).toFixed(4)} cm /Im0 Do Q`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePt[0]} ${pagePt[1]}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    [`<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /${img.filter} /Length ${img.bytes.length} >>\nstream\n`, img.bytes, '\nendstream'],
  ];
  const parts = [enc('%PDF-1.6\n%\xe2\xe3\xcf\xd3\n')], offs = [];
  let len = parts[0].length;
  const push = b => { parts.push(b); len += b.length; };
  objs.forEach((o, i) => {
    offs.push(len);
    push(enc(`${i + 1} 0 obj\n`));
    for (const p of [].concat(o)) push(typeof p === 'string' ? enc(p) : p);
    push(enc('\nendobj\n'));
  });
  const xref = len;
  push(enc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`));
  push(enc(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(len);
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const MM_PT = 72 / 25.4;

// canvas (the page at dpi) -> PDF Blob. zlib-compressed RGB where the browser has CompressionStream, else JPEG.
export async function makePdf(canvas, paper, dpi) {
  const w = canvas.width, h = canvas.height, pagePt = [+(paper.w * MM_PT).toFixed(3), +(paper.h * MM_PT).toFixed(3)];
  let img;
  if (typeof CompressionStream !== 'undefined') {
    const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;   // RGBA -> RGB in place (writes trail reads)
    for (let k = 0, o = 0; k < px.length; k += 4) { px[o++] = px[k]; px[o++] = px[k + 1]; px[o++] = px[k + 2]; }
    const rgb = px.subarray(0, w * h * 3);
    const bytes = new Uint8Array(await new Response(new Response(rgb).body.pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    img = { w, h, dpi, bytes, filter: 'FlateDecode' };
  } else {
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.95));
    img = { w, h, dpi, bytes: new Uint8Array(await blob.arrayBuffer()), filter: 'DCTDecode' };
  }
  return new Blob([buildPdf(img, pagePt)], { type: 'application/pdf' });
}

// PNG bytes -> the same PNG with a pHYs chunk (pixels per metre) right after IHDR, replacing any old one.
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function pngDpi(png, dpi) {
  const ppm = Math.round(dpi / 0.0254), dv = new DataView(png.buffer, png.byteOffset, png.length);
  const chunk = new Uint8Array(21), cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9); chunk.set(enc('pHYs'), 4); cv.setUint32(8, ppm); cv.setUint32(12, ppm); chunk[16] = 1;
  cv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const parts = [png.subarray(0, 33), chunk];   // 8 signature + 25 IHDR
  for (let at = 33; at < png.length;) {
    const n = dv.getUint32(at), type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type !== 'pHYs') parts.push(png.subarray(at, at + 12 + n));
    at += 12 + n;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
