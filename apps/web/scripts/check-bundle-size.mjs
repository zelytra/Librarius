#!/usr/bin/env node
/**
 * Bundle budget for the PWA — run after `pnpm web:build`, blocking in CI.
 *
 *   node apps/web/scripts/check-bundle-size.mjs [--dist <path>]
 *
 * The app is read on a phone, often on a bookshop's mobile network, so what matters is
 * the number of bytes on the wire, not the number on disk: every text asset is measured
 * gzipped, at the compression level nginx serves it with (see apps/web/nginx.conf).
 *
 * Three things are measured, because they fail in three different ways:
 *
 *   - the *initial payload*, everything index.html pulls before the first screen can
 *     paint. That is the figure the user waits on;
 *   - each *deferred asset* taken on its own, so one screen quietly importing a chart
 *     or date library shows up as that screen rather than diluted in a total;
 *   - the *whole build*, since the service worker precaches all of it right after the
 *     first load — bytes parked in a lazy chunk are still bytes the phone downloads.
 *
 * Budgets are deliberately close to the current measurement: a budget with 60% of slack
 * catches nothing. Raising one is allowed, silently is not — the number lives here, in
 * the diff, and the pull request has to say why it moved.
 */

import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Budgets in kB (1000 bytes, the unit Vite reports), measured on 2026-07-29 against
 * 2884ffd, once the routes were code split.
 *
 * The rule, which matters more than the figures: **the measurement plus about 15%**.
 * A budget with 60% of slack catches nothing, and one set flush against the current
 * size gets switched off the first time it goes red.
 *
 * - `initial` — measured 147.1 kB gz when this figure was first set at 155 kB, and it had
 *   quietly drifted to 154.9 kB by 2026-08-01 with no re-derivation (the desktop layout
 *   waves #173/#175 landed behind the route split and did not move it). Two changes then
 *   pushed it over together: #199's Author-page API hooks land in
 *   `api/generated/librarius.ts`, which every eager screen — Home included — imports, and
 *   #183's per-kind shelf labels are eager copy as well. Re-derived to the new measurement,
 *   still well clear of the 200 kB gz ceiling issue #79 sets for the product, which leaves
 *   somewhere to raise it to on purpose.
 * - `chunk` — measured 5.2 kB gz for the Workbox runtime and 3.8 kB for the heaviest
 *   screen (Detail). Set at 10 kB: a screen can more than double as it gains features,
 *   but a charting library landing in Stats (~50 kB gz) fails, and it fails naming
 *   Stats.
 * - `total` — measured 199.8 kB. Set at 230 kB.
 *
 * `total` moves for the English locale (#77): a second language is eager, permanent and
 * decided, exactly the kind of baseline change this figure is re-derived for. What the
 * locale itself costs is small — 198.4 kB before it, 199.8 kB after, so 1.4 kB gz, JSON
 * sharing most of its vocabulary with the French it sits next to. What the move actually
 * reflects is that the ceiling had not been re-derived since it was set from a 176.4 kB
 * measurement, while `main` had drifted to 198.4 kB: the check was one merge away from
 * going red on whatever landed next, locale or not. 230 kB was the measurement plus the
 * usual ~15%.
 *
 * `total` moves again to 245 kB for the catalog detail page: an unowned search result now
 * opens its own fiche (route + chunk), a permanent precached screen, and the whole build
 * measured 233.3 kB gz once it landed — the accumulated growth since 199.8 kB (the Author
 * bibliography's eager API hooks among it) had already spent the old ceiling's slack, and
 * this route crossed it. Re-derived to the new measurement with headroom, still far under
 * the eager `initial` ceiling that is the figure the reader actually waits on.
 *
 * `initial` moves to 172 kB for the Home showcase (2026-11): the front of Home — the library's
 * figures, a fan of covers, the book being read now — is eager by design, being the first
 * screen, and the copy of the browser collector, the series blocks and the grouped author page
 * lands in the eager locales. `main` already measured 160.4 kB, 99% of the 162 kB ceiling, so
 * the check was one eager change away from red whatever landed; this one measured 162.6 kB.
 * Re-derived to the measurement plus ~6%, still well clear of #79's 200 kB product ceiling.
 *
 * Both move again for the web-runtime upgrade of 2026-11 (React 19.3, TanStack Query 5.107,
 * i18next 26.7, react-router 8.5): measured from the source maps, react-dom grew by ~88 kB of
 * source and TanStack Query by as much, all of it eager — no import of ours changed. The upgrade
 * measured 175.1 kB initial and 252.2 kB whole build, against 162.8 and 240.0 before it. A
 * deliberate baseline change, so re-derived: `initial` 186, `total` 268, the measurement plus ~6%.
 *
 * `total` moves to 285 kB for shared reviews (#205–#208, 2026-11): `main` measured 266 kB, 99%
 * of its ceiling, after the scan sessions and people search landed; the readers' reviews block,
 * review reports and their copy in both eager locales took it to 268.6 kB. Re-derived to the
 * measurement plus ~6%; `initial` (179 kB, 96%) is untouched.
 *
 * `initial` moves to 199 kB and `total` to 310 kB for the batch #411–#421 (2026-11): `main`
 * measured 180.7 kB initial and ~285 kB whole build. Most of the growth is copy in the two
 * eager locales (+4 kB gz: the two status families, the outcome messages, the reading sheet,
 * the value panel), then the eager Home — the sky behind the pile of pages read, drawn in CSS
 * (+2 kB) — and the toast region every screen shares. Measured 188.5 kB and 293.0 kB.
 * Re-derived to the measurement plus ~5%, `initial` kept under #79's 200 kB product ceiling.
 *
 * `total` moves to 320 kB for achievements and levels (#287, 2026-11): measured 304.4 kB, 98% of
 * 310, the screen and the copy of nineteen achievements in both eager locales. `initial`
 * measured 192.8 kB and stays at 199, under #79's 200 kB product ceiling — the next eager
 * addition will have to make room rather than raise it.
 *
 * `total` moves to 340 kB for the batches #450–#482 (2026-11): saved views and the manual
 * order, bulk selection, the friends and outside ratings on a title, the kind filters, the
 * reading calendar — screens and copy in both eager locales. `main` sat at 99% of 320 for
 * several merges and this batch measured 321.1 kB; re-derived to the measurement plus ~6%.
 * `initial` measured 195.4 kB and stays at 199, under #79's 200 kB product ceiling.
 *
 * `initial` comes down for the social batch (#494–#497, #209, #210, 2026-11): `main` measured
 * 198.6 kB of 199, and the batch's copy in both eager locales would have pushed it past #79's
 * 200 kB ceiling. Rather than raising it, English moved out of the eager payload — French, the
 * default and the fallback, stays bundled; English is fetched on first use (`i18n/index.ts`).
 * Measured 186.3 kB; the budget stays at 199, which leaves room the next screens can spend.
 * The English chunk gets a budget of its own (`locale`), like the decoder, rather than a raised
 * `chunk` that would loosen every screen's. `total` moves to 360 kB: measured 343.5 kB with the
 * feed, the profile page and their copy, re-derived to the measurement plus ~5%.
 *
 * `total` moves to 385 kB for the batch #540–#560 (2026-11-20): `main` measured 358.1 kB, 99% of
 * 360, and had sat there since the social batch. Settings split into categories, the reading
 * sheet's three themes, the blank and multi-title sheets, and their copy in both locales
 * measured 365.0 kB. Re-derived to the measurement plus ~5%; `initial` (189.9 kB) is untouched,
 * and Settings stays under the per-screen `chunk` by loading its data category on its own.
 *
 * `total` moves to 410 kB for the batch #74/#533/#605 (2026-11-21): `main` sat at 99% of 385
 * after #603, and the legal documents (#74) — the terms, the privacy policy and the legal
 * notice, in both languages, read by everyone once at sign-up — add 5.5 kB of text plus their
 * page and the acceptance request, all deferred. Measured 389.5 kB, re-derived to the
 * measurement plus ~5%; `initial` (194.4 kB) is untouched, the documents staying out of it.
 *
 * `total` moves to 435 kB for the batch #627–#631 (2026-11-23): `main` sat at 99% of 410 after the
 * catalog edits (#618–#621) and the trust override (#625), and the help FAQ (#630) adds 7.1 kB of
 * questions and answers in both languages, in a chunk of its own loaded when the page opens.
 * Measured 414.7 kB, re-derived to the measurement plus ~5%. `initial` (198.4 kB) is untouched:
 * the FAQ and the admin Catalogue tab's copy ride with their own chunks rather than the bundled
 * French locale. `locale` moves to 22 kB on the way past: the English file measured 19.6 kB,
 * 98% of 20 — measurement plus ~10%.
 *
 * `initial` moves to 200 kB, #79's product ceiling itself, for the batch #657–#661 (2026-11-30):
 * `main` measured 198.9 kB, 122 bytes under 199, and the batch adds 586 bytes gzipped to the
 * first payload — the reading-list route and the short labels its five features leave in the
 * bundled French locale (the year arrows, the custom colour, the series field, the list links).
 * Their long copy already rides with its own chunks (`readingList:`, `seriesFile:`), the way the
 * FAQ's does. Measured 199.5 kB. The ceiling is not a budget to re-derive past: the next eager
 * addition has to make room — the per-screen labels still in `fr.json` are where it is.
 *
 * `initial` comes back down to 199 kB for #663 (2026-11-30), by making that room: the heaviest
 * blocks of `fr.json` read only by a lazy screen left the bundled locale for namespaces their
 * chunks register, the way the FAQ's did — `landing:` (1.4 kB gz of the 21.2 kB file), `stats:`
 * (0.8), `catalogEdit:` (0.8) and `scan:` (0.8). Measured 195.7 kB, from 199.5. `admin` (1.2) was
 * measured too and stays bundled: with both its languages in the admin chunk, that chunk
 * measured 11.3 kB, over the per-screen `chunk` budget, and loosening that budget for every screen
 * costs more than the 1.2 kB is worth. `settings`, `home`, `achievements`, `goal` and
 * `notifications` weigh as much, but the eager shell or Home reads part of each.
 *
 * `total` moves to 458 kB for #799 (2026-12-09): `main` sat at 99.9% of 435 after the v1.0.4
 * release, and the PWA import adds the bookmark's « Envoyer à Pagivore » and the import screen's
 * receiving end. The collector, the in-app window and that receiving end now load on demand in
 * a chunk of their own, which keeps the Data settings chunk at 5.2 kB, well inside `chunk`, at
 * the price of one more file. Measured 435.9 kB, re-derived to the measurement plus ~5%;
 * `initial` is untouched.
 *
 * Earlier re-derivations, kept because they are the precedent: the react-router 8 and
 * orval 8 upgrade (#157) trimmed both figures, more than @capacitor/core (#154) had
 * added. #146 and #152 did **not** move them — both landed behind the route split, in
 * the Discover and Detail chunks. That is the distinction to keep: the budget is
 * re-derived when the baseline deliberately changes, never merely because a screen grew.
 */
const BUDGET_KB = {
  initial: 199,
  chunk: 10,
  total: 458,
  // The English locale (#497), fetched on first use: 16.1 kB measured. A whole interface's copy
  // is one file by nature, so it has a budget of its own rather than the per-screen `chunk`.
  // 20 since 2026-11-21: the copy grew with the interface to 18.0 kB, flush on the old 18, with
  // the legal pages' chrome (#74) and the in-app import (#570). Measurement plus ~10%.
  // 22 since 2026-11-23: 19.6 kB measured with the catalog edits and the trust override.
  locale: 22,
  // The barcode decoder's loader (#436): `barcode-detector`'s Emscripten glue, 14.7 kB measured.
  // A named exception rather than a raised `chunk` budget, which would loosen every screen's.
  // It is fetched only by a browser with no BarcodeDetector, on the scan screen, and the
  // service worker does not precache it (vite.config.ts), so `total` leaves it out as well.
  decoder: 17,
  // The decoder itself (#440), ZXing in WebAssembly: 409 kB gzipped measured. Served by the app
  // since a CDN copy failed wherever the CDN is blocked; fetched only by a browser with no
  // BarcodeDetector, when the scan screen opens the camera, and never precached.
  decoderWasm: 430,
};

/** The barcode decoder's assets, each with a budget of its own; see `BUDGET_KB.decoder*`. */
const DECODER = /^assets\/ponyfill-[\w-]+\.js$/;
const DECODER_WASM = /^assets\/zxing_reader-[\w-]+\.wasm$/;
/** The link-preview image (#741): fetched by crawlers and chat clients, never precached. */
const SHARE_IMAGE = /^og-image\.png$/;
/**
 * Written after the service worker's manifest, so never precached: the pre-rendered public
 * pages (#742), each fetched only by whoever opens that page, and the crawler files (#740).
 */
const NOT_PRECACHED = /^(?:welcome\.html|legal\/[\w-]+\.html|robots\.txt|sitemap\.xml)$/;
/** A locale loaded on demand; see `BUDGET_KB.locale`. */
const LOCALE = /^assets\/en-[\w-]+\.js$/;

/** Compressed on the wire by nginx; anything else (images, fonts) is already binary. */
const COMPRESSED = new Set(['.js', '.mjs', '.css', '.html', '.json', '.svg', '.webmanifest', '.wasm']);

const here = dirname(fileURLToPath(import.meta.url));
const distArg = process.argv.indexOf('--dist');
const dist = resolve(distArg === -1 ? join(here, '..', 'dist') : process.argv[distArg + 1]);

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/** Bytes actually transferred: gzipped for text, as-is for the rest. */
function transferSize(file) {
  const body = readFileSync(file);
  const ext = file.slice(file.lastIndexOf('.'));
  return COMPRESSED.has(ext) ? gzipSync(body).length : body.length;
}

/**
 * The initial payload, read from the built index.html rather than guessed: whatever
 * Vite decided to inline, preload or split, the browser downloads exactly the scripts,
 * stylesheets and module preloads listed there.
 *
 * Every pattern is case-insensitive. Vite emits lower case and nothing here is a
 * security filter — but a tag matcher that only knows one case is the kind of thing
 * that reads correct and silently stops matching, and a budget that matches nothing
 * passes for ever.
 */
function initialAssets(html) {
  const assets = new Set();
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const isScript = /^<script\b/i.test(tag);
    const isRenderPath = /rel="(?:stylesheet|modulepreload)"/i.test(tag);
    if (!isScript && !isRenderPath) continue;
    const href = tag.match(/(?:src|href)="([^"]+)"/i)?.[1];
    // Third parties (the Google Fonts stylesheet) are not ours to budget.
    if (href && !/^(?:https?:)?\/\//i.test(href)) assets.add(href.replace(/^\//, ''));
  }
  return [...assets];
}

const kB = (bytes) => bytes / 1000;
const fmt = (bytes) => `${kB(bytes).toFixed(1)} kB`;
const pad = (name) => name.padEnd(42);

const files = listFiles(dist).map((file) => ({
  name: file.slice(dist.length + 1).replaceAll('\\', '/'),
  bytes: transferSize(file),
}));
const byName = new Map(files.map((f) => [f.name, f]));

const initialNames = initialAssets(readFileSync(join(dist, 'index.html'), 'utf8'));
// A budget that measures nothing passes for ever. Both cases below mean the parsing no
// longer matches what Vite emits, and have to be read as a broken check, not as a pass.
if (initialNames.length === 0) {
  console.error(`No script or stylesheet found in ${join(dist, 'index.html')} — check broken.`);
  process.exit(2);
}
const missing = initialNames.filter((name) => !byName.has(name));
if (missing.length > 0) {
  console.error(`index.html references files that are not in ${dist}: ${missing.join(', ')}`);
  process.exit(2);
}

const initial = initialNames.map((name) => byName.get(name));
const initialBytes = initial.reduce((sum, f) => sum + f.bytes, 0);
// What the service worker precaches: everything but the decoder it is told to ignore.
const precached = files.filter(
  (f) => !DECODER.test(f.name) && !DECODER_WASM.test(f.name) && !SHARE_IMAGE.test(f.name) && !NOT_PRECACHED.test(f.name),
);
const totalBytes = precached.reduce((sum, f) => sum + f.bytes, 0);
// Everything the browser fetches later: the lazy routes and the service worker runtime.
const deferred = files
  .filter((f) => /\.(?:js|css)$/.test(f.name) && !initialNames.includes(f.name))
  .sort((a, b) => b.bytes - a.bytes);

const failures = [];
function check(label, bytes, budgetKB, detail) {
  const over = bytes - budgetKB * 1000;
  if (over > 0) failures.push({ label, bytes, budgetKB, over, detail });
  return `${fmt(bytes)} / ${budgetKB.toFixed(1)} kB  (${Math.round((kB(bytes) / budgetKB) * 100)}% of budget)`;
}

console.log(`\nBundle budget — ${dist}\n`);

console.log('Initial payload — what index.html loads before the first screen paints');
for (const f of initial) console.log(`  ${pad(f.name)}${fmt(f.bytes).padStart(10)}`);
console.log(`  ${pad('')}${'—'.repeat(10)}`);
console.log(`  ${pad('initial')}${check('Initial payload', initialBytes, BUDGET_KB.initial, initial)}\n`);

console.log('Deferred assets — the lazy routes and the service worker runtime');
for (const f of deferred) {
  console.log(`  ${pad(f.name)}${fmt(f.bytes).padStart(10)}`);
  const budget = DECODER.test(f.name) ? BUDGET_KB.decoder : LOCALE.test(f.name) ? BUDGET_KB.locale : BUDGET_KB.chunk;
  check(`Deferred asset ${f.name}`, f.bytes, budget, [f]);
}
console.log('');

for (const f of files.filter((file) => DECODER_WASM.test(file.name))) {
  console.log('Barcode decoder — fetched on demand by the scan screen, never precached');
  console.log(`  ${pad(f.name)}${check(`Decoder ${f.name}`, f.bytes, BUDGET_KB.decoderWasm, [f])}\n`);
}

console.log('Whole build — what the service worker precaches after the first load');
console.log(`  ${pad(`${precached.length} files`)}${check('Whole build', totalBytes, BUDGET_KB.total, precached)}\n`);

console.log('Sizes are gzipped for text assets, raw for the rest.\n');

if (failures.length === 0) {
  console.log('OK — every budget is respected.\n');
  process.exit(0);
}

const lines = [`${failures.length} bundle budget(s) exceeded:`, ''];
for (const f of failures) {
  const percent = ((f.over / (f.budgetKB * 1000)) * 100).toFixed(1);
  lines.push(`  ${f.label}: ${fmt(f.bytes)}, budget ${f.budgetKB.toFixed(1)} kB`);
  lines.push(`    over by ${fmt(f.over)} (+${percent}%)`);
  const heaviest = [...f.detail].sort((a, b) => b.bytes - a.bytes).slice(0, 5);
  if (heaviest.length > 1) {
    lines.push('    heaviest files:');
    for (const file of heaviest) lines.push(`      ${pad(file.name)}${fmt(file.bytes).padStart(10)}`);
  }
  lines.push('');
}
lines.push('Either bring the payload back down — a dependency that can be lazy loaded, an');
lines.push('import pulling a whole library — or raise the budget in');
lines.push('apps/web/scripts/check-bundle-size.mjs and say why in the pull request.');

const report = lines.join('\n');
console.error(report);
// Surfaces the reason at the top of the run rather than only in the step log. The
// percent signs have to be escaped before the newlines, or their own escape is eaten.
if (process.env.GITHUB_ACTIONS === 'true') {
  const escaped = report.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.log(`::error title=Bundle budget exceeded::${escaped}`);
}
process.exit(1);
