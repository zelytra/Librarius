import { createContext, useContext, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { SITE_NAME, absoluteUrl } from './site';

/**
 * What a page tells search engines and link previews about itself (#741).
 *
 * A public page (`index: true`) names its canonical address on production, whichever host
 * served it, and may carry structured data; every other screen is a member's own library,
 * kept out of the index. The same function writes the live document's head in the browser
 * and the pre-rendered pages' head at build time (`src/prerender.tsx`, #742), so the two
 * cannot say different things.
 */
export interface PageMeta {
  /** The page's own title; the site name is appended. */
  title?: string;
  description?: string;
  /** The page's path, for its canonical URL. Only read on an indexable page. */
  path?: string;
  /** Whether search engines may index the page. Off unless said: most screens are private. */
  index?: boolean;
  /** A schema.org graph, written as JSON-LD. */
  structuredData?: object;
}

/** Marks the head elements this module owns, so a later page can update or drop them. */
const OWNED = 'data-page-meta';

export function pageTitle(title?: string): string {
  return title ? `${title} · ${SITE_NAME}` : SITE_NAME;
}

function ensure(doc: Document, selector: string, create: () => Element): Element {
  const existing = doc.head.querySelector(selector);
  if (existing) return existing;
  const element = create();
  doc.head.appendChild(element);
  return element;
}

function setMeta(doc: Document, key: 'name' | 'property', value: string, content: string | undefined) {
  const selector = `meta[${key}="${value}"]`;
  if (content === undefined) {
    doc.head.querySelector(selector)?.remove();
    return;
  }
  ensure(doc, selector, () => {
    const element = doc.createElement('meta');
    element.setAttribute(key, value);
    return element;
  }).setAttribute('content', content);
}

/**
 * JSON for a `<script>` element: `<` is escaped, so no string in the data can close the
 * element early once the head is serialised into a pre-rendered page.
 */
function scriptJson(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function applyPageMeta(doc: Document, meta: PageMeta): void {
  const title = pageTitle(meta.title);
  const indexable = meta.index === true;
  const url = indexable && meta.path ? absoluteUrl(meta.path) : undefined;

  doc.title = title;
  setMeta(doc, 'name', 'robots', indexable ? 'index, follow' : 'noindex, nofollow');
  // A screen without a description of its own keeps the site's, from index.html.
  if (meta.description !== undefined) {
    setMeta(doc, 'name', 'description', meta.description);
    setMeta(doc, 'property', 'og:description', meta.description);
  }
  setMeta(doc, 'property', 'og:title', title);
  if (url) setMeta(doc, 'property', 'og:url', url);

  if (url) {
    ensure(doc, 'link[rel="canonical"]', () => {
      const link = doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      return link;
    }).setAttribute('href', url);
  } else {
    doc.head.querySelector('link[rel="canonical"]')?.remove();
  }

  const ldSelector = `script[type="application/ld+json"][${OWNED}]`;
  if (meta.structuredData) {
    ensure(doc, ldSelector, () => {
      const script = doc.createElement('script');
      script.setAttribute('type', 'application/ld+json');
      script.setAttribute(OWNED, '');
      return script;
    }).textContent = scriptJson(meta.structuredData);
  } else {
    doc.head.querySelector(ldSelector)?.remove();
  }
}

/**
 * Where a pre-render collects the meta of the page it renders (#742): effects do not run on
 * the server, so the page hands its meta over during render instead. Absent in the browser.
 */
export const PageMetaCollector = createContext<{ current?: PageMeta } | null>(null);

/**
 * Applies `meta` to the document while the calling screen is shown. It re-applies on a
 * language switch, which resets the tab title to the site name (`i18n/index.ts`).
 */
export function usePageMeta(meta: PageMeta): void {
  const { i18n } = useTranslation();
  const collector = useContext(PageMetaCollector);
  if (collector) collector.current = meta;
  const { title, description, path, index } = meta;
  const structuredData = meta.structuredData ? JSON.stringify(meta.structuredData) : undefined;
  useEffect(() => {
    applyPageMeta(document, {
      title,
      description,
      path,
      index,
      structuredData: structuredData ? (JSON.parse(structuredData) as object) : undefined,
    });
  }, [title, description, path, index, structuredData, i18n.language]);
}
