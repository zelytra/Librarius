# Imports

A reader brings their library from Booknode, Babelio, Mangacollec, a CSV (Goodreads…) or a
Librarius export. Every import is a **job**: `POST` starts it and answers an id, the screen polls
`GET /api/import/jobs/{id}` for `total`, `imported`, `skipped` and the outcome. A finished job
also says how many of the imported titles went to the wishlist (`wished`), and carries a
`warning` when it does not hold the whole library (#644).

## Getting the library out of the source site

> **The pseudo first** (#653). An import is automatic from the member's pseudo alone: that is the
> first goal for every source. The collector and file uploads are fallbacks for what a server
> cannot reach. When a source has data the pseudo import misses, the fix belongs in the
> server's importer before anything is added to the collector.

- **Booknode by pseudo** (`POST /api/import/booknode`): the server reads
  `booknode.com/profil/<pseudo>/biblio-table`, every page of it. A 404 means no such
  profile; a 403/429/503 means Booknode turned the server away, and the message says so.
  The library table carries no reading date (#645). **The reading history**
  (`/profil/<pseudo>/historique`, #651) does, by the month, and **the pseudo import reads it
  too** (#653): the page is drawn client-side, but its server-rendered HTML carries the year it
  shows as JSON on the Vue root — `data-year`, `data-table-years` (every year and its totals),
  `data-current-year-details` (the months and their `reads[{list_id, book}]`) and `data-lists`
  (the tiers). `BooknodeImporter` fetches the page, keeping the session cookies it sets and its
  `meta[name=csrf-token]`, then every other year it lists from `GET /profil/<pseudo>/historique/<year>`
  — the address the page's script asks when a year is opened (read off a browser's network log):
  JSON `{"details": [months]}` of the same shape, requested with `Accept: application/json`,
  `X-Requested-With: XMLHttpRequest`, the page as `Referer` and its CSRF token. A history read in part or
  not at all keeps the library whole and ends the job with a `warning` ("N années sur M").
  As a fallback, after the library pages the
  collector opens that page in a hidden same-origin frame (`CollectorEnv.render`), clicks every
  closed year (the site's script draws a year's months on click), waits for each year's months
  to arrive and then to stop, and adds the `.one_month` blocks to the same file. When the frame
  is refused it keeps the library and says so; run on the history page itself, it saves the
  history alone. `BooknodeHistoryParser` reads them —
  each title dated the first of its latest month, `readMonthOnly`, its tier read like the
  library's. A history collected with the library dates the library's read rows
  (`CollectedLibrary.datedByHistory`, matched on the title and on the first author the history
  names, the library naming them all); on its own, its rows are `datesOnly`: they date a title
  already held and never add one. The finish is stored with
  `reading_progress.finished_month_only` (V56).
  A page refused **part-way** keeps what the earlier pages read: the job ends `DONE` with those
  titles and a `warning` naming the page it stopped at and pointing to the collector
  (`IncompleteImportException`, #644) — it no longer passes for the whole library.
- **The collector** (Settings → "Librarius : collecter"): **one** bookmarklet for Booknode,
  Babelio and Mangacollec, shown once above the source choice (#507), that the reader runs in
  their own signed-in browser. Its files carry `version` (`COLLECTOR_VERSION`, 2 since #507);
  a file from an older bookmark still imports and Settings says to replace the bookmark. It walks every page,
  keeps only the library rows (Babelio's `li.lib-book` items, never the site's menus) and
  **sends them straight to Pagivore** (#799): a « Envoyer à Pagivore » button appears at the foot
  of the source page, and its tap opens Pagivore's import screen (`/settings/data?receive=1`),
  which starts `POST /api/import/collected` itself — no file to download nor to pick. When the
  browser refuses to open the tab, it downloads `librarius-<source>.json` as before. Babelio's own export (below) is its main way in. On Babelio it also
  follows the wish filter — « Wishlist » (`?s1=3`) on the live site (#506), « Pense-bête » on
  older layouts (#477) — only a filter **of the library page itself**
  (same path, another query, a link or an htmx `hx-get`), never another page whose label
  merely contains « pense » (#502: a readers' selection once brought 100 strangers' books in).
  The file records the filters the page offers (`filters`), so a file sent with a report says
  what the live site calls them. On the server, once a file holds the `li.lib-book` list, a
  page without it is skipped, and Babelio's `list-item`/selection rows are never read; a
  `lib-status--3` row, or one labelled « Wishlist » / « Pense-bête », is filed on the wishlist.
- **Mangacollec** (#448, #456, #503): Mangacollec has no export, but its site loads a member's
  whole collection as one JSON document from `api.mangacollec.com/v2/users/me/collection`.
  The **collector** is the only way in — the pseudo was removed (#503): it only ever worked
  for a public profile, and `POST /api/import/mangacollec` now answers with the way to the
  collector. On mangacollec.com the collector listens to the site's own requests to its API
  (`fetch` and `XMLHttpRequest`, the hook kept between two clicks). When it hears the site load
  `/v2/users/me/collection` itself, it keeps a copy of that answer and replays nothing (#714).
  Otherwise it asks for a **fresh token** the way the site does (#748): the web app keeps no
  lasting token where a script can read it — its session is an HttpOnly cookie on
  `api.mangacollec.com`, traded for a short-lived token at `POST /session/refresh`
  (`credentials: include`, body `{"client":"web"}`), under the Web Lock
  `mangacollec-session-refresh` the site's tabs share, which the collector takes too. Every
  API request carries the client headers the site publishes in `window.APP$CONST`
  (`X-App-Version`, `X-App-Build-Number`, `X-System-Name`, `X-System-Version`): the API answers
  `403 Forbidden` without them. If the refresh fails, it replays **every** header of the site's
  last signed API request, then a token found in the page's storage or a readable cookie — both
  usually expired, kept as fallbacks. It never sends the cookies to `/v2/...`: that endpoint
  answers `Access-Control-Allow-Origin: *`, so the browser blocks a credentialed request
  there. It saves a body only if it is a collection
  (`volumes`, `editions`, `possessions`/`reads`) and, when nothing works, its alert names each
  attempt and its HTTP status (`session renouvelée`, `session du site`, `jeton enregistré`).
  When the reader is not signed in, it asks them to open their collection from the site's menu
  and click again. The file's single page is the document itself, imported with
  `POST /api/import/collected` like the others.
  A raw collection document saved by hand is still accepted by the file picker, recognised by
  its content (`features/settings/mangacollec.ts`).

## Babelio: its own export (#836)

Babelio lets a member download their library as a CSV, so the screen leads there first; the
bookmark still works on Babelio, folded below. « Paramètres » → « Exporter ma bibliothèque », and
« Mes livres » → « Exporter ma wishlist » for the wishes. The files are picked together and sent
as one `POST /api/import/csv`: the later ones lose their header line, and files whose columns
differ are refused. A file that is not valid UTF-8 is read as Windows-1252.

`ImportService.parseCsv` reads its `Statut` (« Pense-bête » or « Wishlist » → the wishlist, with no
category made from the word), and « Date d'entrée dans Babelio » as the day added. The export holds
no cover and no reading date; the enrichment finds covers from the ISBN.

The columns come from public descriptions of the file, not from a real export: its encoding, date
format and rating scale are still to be checked on one.

## On a phone, in the PWA: Mangacollec's bookmark (#799, #836)

A PWA cannot do what the app does (#570): no browser lets a page script another site, and
Mangacollec has no export. The bookmark is therefore the way in on a phone too.

An **installed** PWA opens another site in an overlay (`SFSafariViewController` on an iPhone, a
Custom Tab on Android) that gives no access to bookmarks. The member has to reach the real browser
(`sourceLink.ts`):

- **iPhone**: the button uses `x-safari-https://`, which opens Safari itself. Apple does not
  document that scheme; it is used from iOS 17 on, the ordinary address below.
- **Android**: the overlay's own menu, « Ouvrir dans Chrome ». The steps say so.

The screen shows the steps of the phone in hand, both on a computer:

1. **Once**: « Copier le favori », bookmark any page in the browser, then replace that bookmark's
   address with the copied code.
2. **Each import**: « Ouvrir Mangacollec », sign in, tap the bookmark, then « Envoyer à Pagivore ».

The collector, the in-app window and the receiving end load on demand, in a chunk of their own:
the Data settings chunk stays inside its budget.

How the hand-over works:

- `bookmarkletHref()` serializes the collector with `pagivoreSaver(origin)` as its save, aimed at
  the Pagivore origin that built the bookmark (production or staging).
- The tab opens on the reader's tap, after the collection, never at its start: a tab sent to
  the background is throttled on phones, and a Babelio walk spans several pages. The tap is also
  the gesture that lets the browser open a tab at all.
- The import screen (`receiveCollected.ts`) posts `pagivore-ready` to its opener; the source tab
  answers, to Pagivore's origin only and only from the tab it opened, with
  `{type: 'pagivore-collected', file}`; the screen imports it and answers `pagivore-received`.
- The screen accepts a message only from `https://` Babelio, Booknode or Mangacollec (with or
  without `www.`), only a valid collected file, only once, and only signed in. Signed out, it
  asks the reader to sign in, then to tap « Envoyer à Pagivore » again — the button stays on the
  source page.
- Android may open Pagivore's address in the installed PWA, which has no link to the source tab.
  When nothing answers within 8 seconds the source page also offers « Enregistrer le fichier »,
  and Pagivore, opened without a source tab, says to pick that file. A late answer (a sign-in in
  between) still goes through.
- On an iPhone the Pagivore tab opens in **Safari**, not in the installed PWA, whose storage is
  its own: the reader signs in to Pagivore in Safari once. The import lands in the account, so
  the PWA shows it.
- Mangacollec sends `Cross-Origin-Opener-Policy: same-origin-allow-popups`, which keeps the link
  between the two tabs; Babelio and Booknode send none.

**Why not a sign-in through the server.** Babelio's login form would let the API sign in with
the reader's password, but `api.mangacollec.com/session` answers `403 Forbidden` to any client
that is not its site or its apps, before it checks a password. One method for both meant the
bookmark.

## In the mobile app: signing in inside the app (#570)

The collector asks a reader to install a bookmarklet, which phone browsers make awkward and
the native app cannot run at all. In the app, Settings offers **« Se connecter à … et
importer »** instead: the source site opens in a window the app owns, the reader signs in as
usual, opens their library, and taps the **« Importer dans Librarius »** button pinned over
the page. The same collector then runs in that page and hands the file straight back to the
app, which imports it with `POST /api/import/collected` — no bookmark, no download, no file
picker.

How the options compared:

| Option | Reads the signed-in page | Sends the file back | Verdict |
|---|---|---|---|
| `@capacitor/browser` (Custom Tabs, `SFSafariViewController`) — already a dependency | no: the system browser runs no script of ours | no | ✗ |
| A popup or iframe from the web app | no: the third-party origin is cross-origin | no | ✗ |
| A browser extension | yes | yes | heavier than the bookmarklet it would replace, one per browser, a store review each |
| A native plugin of our own around a `WebView` | yes | yes | native code on two platforms to write and keep |
| **`@capgo/inappbrowser`** (MIT, Capacitor ≥ 8) | **yes**: `executeScript` in the page | **yes**: `window.mobileApp.postMessage` → `messageFromWebview` | **chosen** |

What the code does (`features/settings/inAppImport.ts`):

- `openWebView` on the source's sign-in page (`IN_APP_START`), and on every
  `browserPageLoaded` an `executeScript` of `inAppCollectorScript()`
  (`features/settings/collector.ts`): it pins the button — once per page, on the right edge
  half-way down, clear of the sites' top and bottom bars (#716) — and its click runs
  `collectLibrary` with `postToApp` as the save, so the file is posted to the app instead of
  downloaded. A `MutationObserver` puts the button back whenever the page removes it (a page
  that rebuilds its body, #715), and it comes back once a collection ends without a file, so a
  single-page site such as Mangacollec can be tapped again (#714). The collector is the bookmarklet's, unchanged: one code path for both.
- The first `messageFromWebview` that holds a collected file closes the window and resolves
  with it; closing the window first resolves with nothing, and the screen stays as it was.
- Nothing about the session leaves the window: the collector reads the pages, the app only
  receives the rows it would have downloaded. The sites' terms of use apply as they do to
  the bookmarklet — the import reads the reader's own library, at a reader's pace.
- On the web the bookmarklet stays: no browser lets a page script another origin, and an
  extension was judged not worth it (table above). On a phone it sends the library to Pagivore
  rather than a file (section above, #799).

Not yet run on a device: the flow is locked by tests with the plugin faked, and needs a try on
Android and iOS against the live sites — in particular the size of a large Mangacollec
collection through the bridge.

## What a row becomes

| Source | Read from it |
|---|---|
| Booknode | title, author, cover, status from the badge's class; tier (diamant, or, argent, bronze) → the built-in Platine / Or / Argent / Bronze category (diamant also rated 5; before V46 it filed under Or); the list ("manga or", "BD", "romance") → kind and genre; "envies" → wishlist; the date added → the acquisition date only. A read title is imported **undated** (#645): the date is the day the title went on the shelf, and a title moved there from « Envies » keeps the day of the wish |
| Babelio | title, author, cover, status ("Lu", "En cours", "À lire", "Abandonné"), the reader's own rating, the reading date; "Pense-bête" → wishlist |
| CSV | title, author, status, rating, dates, ISBN, length — French and English headers |
| Mangacollec | `MangacollecImporter`: every volume in `possessions` or `reads` becomes "Série [Édition] Tome n" (a one-shot keeps the bare title), with its ISBN, its cover and the day it was added; a volume read is READ on the day of its `reads` row, one held and unread is to read, one **read but not held is `NOT_OWNED`**; a held box set (`box_possessions`) is a `BOX_SET`; the edition name gives the format (Deluxe/Perfect/Intégrale → `DELUXE`, reliée → `HARDCOVER`, Grand format → `LARGE`, poche → `POCKET`); type "Roman" → a book, otherwise a manga. Mangacollec names no author: the enrichment that follows finds them from the ISBN. A named edition ("Berserk Edition Prestige") is a series of its own, so its volume numbers do not collide with the standard edition's |

## How it is written

`ImportService.persist` writes **100 titles per transaction** and publishes its progress after
each batch: one transaction for a 2,400-title library ran past the 60 s transaction timeout
and was rolled back whole. A volume joins its series (`ImportTitle`); an entry with nothing to
tell about its edition shares the work's bare edition instead of founding one more.

How `ImportTitle` finds the series (#642):

- the catalog's markers (`VolumeParser`): "Série, Tome 3", "Série Vol. 2", "Série T5", "Série #12";
- after them, the other words Booknode numbers a run with, only after the series' comma and
  ending the title or opening its subtitle: "La Passe-miroir, Livre 1 : …", "Série, Saison 2",
  "Série, Partie 1", "Série, Épisode 3" ("Le Livre des heures" stays standalone);
- a decimal volume ("Série, Tome 1.5") is a novella: it joins the series **without a number**,
  so it never takes the place of volume 1;
- a bracket in the series is kept whole ("U4 (BD), Tome 1" → "U4 (BD)").

`SeriesRepository.findByKindAndTitle` matches the title case-blind, then accent- and
punctuation-blind (`genre_code`, V6), so "Le Vaisseau d'Amelia" and "Le Vaisseau d'Amélia" are
one series. A title an earlier import left standalone joins its series when the library is
imported again.

**Importing again completes** what is already there instead of skipping it: the tier, the
kind (the title is moved to an entry of the right kind), the rating, the reading date and the
genre a title lacks — never overriding what the reader set. It also takes back a reading date
an earlier import invented (#645): a finish with no start that falls on the very day the
source says the title was added is cleared when the source tells no reading date. A title already held, or listed
twice in the file, is not imported twice.

After the import, `ImportEnricher` fills lengths, ISBNs and publishers in from the catalog, in
the background — see [Catalog & book search](https://github.com/zelytra/Librarius/wiki/Catalog-and-Book-Search#filling-in-imported-titles).

The importing reader's own editions do not wait for the schedule (#425): once the job is
done, `ImportFollowUp` runs, on the import worker, consecutive enrichment batches restricted
to that reader's library and wishlist, then consecutive BnF price batches (`PriceRefresher`)
for the editions that now carry an ISBN, then the page-count estimates — at most 20 batches
of each, the rest left to the scheduled passes. `librarius.imports.follow-up.enabled` turns
it off (it is off in the test profile).
