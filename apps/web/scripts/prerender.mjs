#!/usr/bin/env node
/**
 * Pre-renders the public pages to static HTML (#742) — run by `pnpm build`, after `vite build`.
 *
 *   node scripts/prerender.mjs [--dist <path>]
 *
 * A crawler, a social network or a chat client unfurling a link reads the HTML it is sent and
 * often runs no JavaScript: the single-page shell gave it an empty `<div id="root">` and the
 * same head on every page. For each page of `src/publicPages.ts` this writes `<path>.html`
 * into the build — the shell with the page's markup in the root and its own head (title,
 * description, canonical, Open Graph, JSON-LD) — which nginx serves for that path
 * (`site.conf`), and which the browser hydrates instead of re-rendering (`main.tsx`).
 * It also writes the sitemap from the same list.
 *
 * The page is rendered by the application's own code, bundled for Node by Vite with the same
 * CSS-module naming as the browser build, inside a jsdom window: the modules that read
 * `window` or `localStorage` when they load find one, as they would in a browser.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { JSDOM } from 'jsdom';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const distArg = process.argv.indexOf('--dist');
const dist = resolve(distArg === -1 ? join(root, 'dist') : process.argv[distArg + 1]);
const outDir = join(root, 'node_modules', '.prerender');

/** The canonical origin, as `src/shared/site/site.ts` names it. */
const ORIGIN = 'https://pagivore.fr';

// A browser for the modules that expect one. Only what they read at load time and while
// rendering; nothing here runs an effect.
const browser = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: `${ORIGIN}/` });
const { window } = browser;
window.matchMedia = (query) => ({
  matches: false, media: query, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
});
for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'location', 'history',
  'HTMLElement', 'Element', 'Node', 'matchMedia', 'getComputedStyle', 'MutationObserver']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true, writable: true });
}

await build({
  configFile: false,
  root,
  mode: 'production',
  logLevel: 'warn',
  plugins: [react()],
  build: { ssr: 'src/prerender.tsx', outDir, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'prerender.mjs' } } },
});

const { renderPage, applyPageMeta, PUBLIC_PAGES } = await import(pathToFileURL(join(outDir, 'prerender.mjs')).href);
const shell = readFileSync(join(dist, 'index.html'), 'utf8');

for (const path of PUBLIC_PAGES) {
  const { html, meta } = await renderPage(path);
  // A page that pre-renders a spinner or a sign-in gate instead of its text passes nothing on
  // to a crawler: fail the build rather than ship it.
  if (!/<h1[\s>]/.test(html)) throw new Error(`${path} pre-rendered without its heading:\n${html.slice(0, 500)}`);
  const page = new JSDOM(shell);
  const doc = page.window.document;
  doc.getElementById('root').innerHTML = html;
  applyPageMeta(doc, meta);
  const file = join(dist, `${path.slice(1)}.html`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `<!doctype html>\n${doc.documentElement.outerHTML}\n`);
  console.log(`  pre-rendered ${path} → ${file.slice(dist.length + 1)}  (${doc.title})`);
}

const urls = PUBLIC_PAGES.map((path) => `  <url><loc>${ORIGIN}${path}</loc></url>`).join('\n');
writeFileSync(
  join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
);
console.log(`  sitemap.xml → ${PUBLIC_PAGES.length} pages`);

rmSync(outDir, { recursive: true, force: true });
window.close();
// The OIDC client loaded with the application keeps timers alive: the work is done.
process.exit(0);
