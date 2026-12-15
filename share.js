// The share link: the greeting, ball size, paper and ball colour in the #fragment (never sent to the server).
// Reading is defensive: the fragment is whatever someone pasted. Bad values fall back to defaults; the greeting is
// only ever shown with textContent and goes through the same length check as typing.
import { SIZES } from './core.js';
import { PAPERS } from './sheet.js';
import { TINTS } from './view.js';
import { clean, MAX_CHARS } from './target.js';

export function encodeState({ text, d, paper, tint }) {
  const q = new URLSearchParams();
  if (text) q.set('t', text);
  q.set('d', String(d / 10)); q.set('p', paper); q.set('b', tint);
  return '#' + q.toString().replace(/\+/g, '%20');
}
export function decodeState(hash) {
  const out = {};
  let q;
  try { q = new URLSearchParams(String(hash || '').replace(/^#/, '')); } catch { return out; }
  const t = q.get('t');
  if (t != null) out.text = clean([...t].slice(0, MAX_CHARS * 4).join(''));  // bounded; the real cap is fitText
  const d = Math.round(parseFloat(q.get('d')) * 10);
  if (SIZES.includes(d)) out.d = d;
  if (Object.hasOwn(PAPERS, q.get('p'))) out.paper = q.get('p');
  if (Object.hasOwn(TINTS, q.get('b'))) out.tint = q.get('b');
  return out;
}
