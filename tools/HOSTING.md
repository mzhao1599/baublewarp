# Hosting baublewarp

baublewarp is a static site with no server code and no uploads: the sheet, the preview, the PDF and the PNG are all
made in the browser. `node tools/release.mjs` builds `dist/`. Upload `dist/` as is. `bash tools/deploy.sh` publishes
to GitHub Pages (repo `mzhao1599/baublewarp`, branch `gh-pages`), served at https://maxzhao.us/baublewarp/.

## Releases

- Bump `VERSION` in `index.html` for every deploy. A VERSION that was already released with other bytes is refused
  (ledger: `tools/releases.json`, commit it with the release).
- `dist/index.html` is the only file that changes between releases. Every module of a release lives in
  `dist/r/<VERSION>/`, so a page opened on an older release keeps loading its own files.
- Build on top of the last deployed `dist/` so older `r/<V>/` folders stay.

## Headers

| Path | Header wanted | Why |
|---|---|---|
| `/`, `/index.html` | `Cache-Control: no-cache` | the switch to a new release |
| `/r/*` | `Cache-Control: public, max-age=31536000, immutable` | released files never change |

`release.mjs` writes these as `dist/_headers` and adds `.nojekyll`. Only some hosts read `_headers` (Netlify,
Cloudflare Pages). **GitHub Pages ignores it** and sends `Cache-Control: max-age=600` for every file, so there:

- a new release reaches a visitor within about 10 minutes (their cached `index.html` expires), not at once;
- `r/<VERSION>/` files are re-checked every 10 minutes instead of cached for a year. They are still never mixed
  across releases, because each release has its own path; only the caching is weaker.

`tools/serve.py --prod` sends the wanted headers, so a local release check shows the Netlify/Cloudflare behaviour,
not GitHub Pages'.

## Outside requests

None. No CDN, no fonts, no analytics: the page loads only its own files.

## Local

- dev: `python3 tools/serve.py 8840` (no-cache on code, the `?v=` import map)
- release check: `node tools/release.mjs --out /tmp/bw-dist --ledger /tmp/bw-ledger.json && python3 tools/serve.py 8841 /tmp/bw-dist --prod`
  (a scratch `--ledger` keeps a test build from recording the VERSION in `tools/releases.json`)
- tests: `node test/parity.mjs` (JS vs the kill-test Python; needs python3, numpy, Pillow),
  `node test/browser.mjs` (headless Chrome: Vision OCR of the reflection, fuzz, share link, print scale; macOS),
  `node test/release.mjs`
- `?og` turns the page into the 1200 x 630 social card, for `og.png` from a headless screenshot: `node test/browser.mjs --og`.
