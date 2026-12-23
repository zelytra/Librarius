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
  titles and a `warning` naming the page it stopped at and asking to import again
  (`IncompleteImportException`, #644) — it no longer passes for the whole library.
- **The collector** (`features/settings/collector.ts`): a script that runs in the source site's
  page, in the member's browser — injected by the mobile app (#570), or run from a bookmark on the
  web, for Mangacollec only (#839). Its files carry `version` (`COLLECTOR_VERSION`).
  It walks every page and keeps only the library rows (Babelio's `li.lib-book` items, never the
  site's menus). On Babelio it also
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
  The **collector** is the only way in, from a bookmark on the web (section below) — the pseudo
  was removed (#503), and `POST /api/import/mangacollec` answers where to go instead.
  **Signed out**, `/user/<pseudo>/collection` is drawn from answers the site preloads and keeps in
  `window.APP$BOOT.responses`, a promise of an array that holds the whole collection document. The
  collector reads it there first (#839): no token, no request. That copy is the page first loaded,
  so a reader who browsed from another page must reload.
  **Signed in**, the site preloads nothing. The collector then listens to the site's own requests to its API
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
  and tap again. The file's single page is the document itself, imported with
  `POST /api/import/collected` like the others.
  A raw collection document saved by hand is still accepted by the file picker, recognised by
  its content (`features/settings/mangacollec.ts`).

## Babelio: its own export (#836)

Babelio lets a member download their library as a CSV, so the screen leads there. « Paramètres » → « Exporter ma bibliothèque », and
« Mes livres » → « Exporter ma wishlist » for the wishes. The files are picked together and sent
as one `POST /api/import/csv`: the later ones lose their header line, and files whose columns
differ are refused. A file that is not valid UTF-8 is read as Windows-1252.

`ImportService.parseCsv` reads its `Statut` (« Pense-bête » or « Wishlist » → the wishlist, with no
category made from the word), and « Date d'entrée dans Babelio » as the day added. The export holds
no cover and no reading date; the enrichment finds covers from the ISBN (#845).

Seen on a real export (#845): Windows-1252, a backtick in « Date d`entrée », dates with a time
("2025-06-08 13:59:39"), ratings out of 5 by halves with "0.0" for none, authors with the family name
first ("Camus Albert"), and a code of Babelio's own ("SI17662053083") where it has no ISBN.

**Authors are turned round** (#847, `FamilyNameFirst`), for a file with Babelio's own date column only:
"Camus Albert" is Albert Camus, "van Vogt A. E." is A. E. van Vogt. A family name of several words with
no particle ("García Márquez Gabriel") comes out wrong: the file does not tell it from "Evans Richard
Paul". The line as listed stays on the row (`ImportedBook.listedAuthor`), so that importing the file
again corrects the books an earlier import recorded family name first, before looking for what is
already held: without that, every one of them would be imported a second time. A work that carries a
catalog reference is left alone, since that catalog wrote its author. Nothing in the database
says a book came from Babelio, so no migration could do it.

## Mangacollec on the web: a bookmark, shown step by step (#839)

Mangacollec left the web in #836 because readers could not install its bookmarklet. It is back at
the owner's request, with the steps drawn for the device in hand
(`features/settings/MangacollecGuide.tsx`, its pictures in `GuideArt.tsx`).

- **The guide** starts on the reader's own device (an iPad calls itself a Mac: `maxTouchPoints`
  tells them apart). Every step done outside Pagivore has a picture; a step done on the screen has
  its real button. Phones cannot drag a bookmark: the reader copies the code, bookmarks the page,
  then replaces that bookmark's address.
- **On a phone, « Ouvrir ma collection » names the browser** (#841, #843). The Mangacollec iOS app
  claims `/user*` (`apple-app-site-association`) and its Android app the whole site
  (`assetlinks.json`), so a plain link opens the app; the site serves the page at no other address.
  On iPhone the link uses `x-safari-https://`, which hands the address to Safari itself, out of the
  window an installed Pagivore opens. Apple does not document that scheme. On Android it is an
  `intent://` for `com.android.chrome`, which
  [Chrome keeps for itself](https://chromium.googlesource.com/chromium/src/+/main/components/external_intents/README.md);
  an installed Pagivore may still open it in a window without bookmarks, and the guide says how to
  leave it.
- **If the button fails**, the step shows the address to type: one entered in the browser's own bar
  never opens an app
  ([Apple TN3155](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links)).
  It is typed rather than copied, because the clipboard still holds the bookmark's code.
- **On Android, a bookmark is run from the address bar**, by typing its name: opened from the
  bookmarks list, it does not act on the current page.
- **`bookmarkletHref()`** serializes `collectLibrary` with `pagivoreSaver` on one line, aimed at the
  Pagivore that built it. Both functions are self-contained, and hold no `//` comment.
- **« Envoyer à Pagivore »** opens `/settings/data?receive=1` from the tap. That screen posts
  `pagivore-ready` to its opener, the bookmark answers with the file, the screen imports it through
  `POST /api/import/collected` and replies `pagivore-received` (`receiveCollected.ts`). The screen
  accepts messages from `https://(www.)mangacollec.com` only, the bookmark from Pagivore's origin and
  from the tab it opened only.
- **Signed out of Pagivore**, the screen asks to sign in, then to send again: Keycloak's round trip
  loses the link to the other tab.
- **When nobody answers** — the tab was refused, or Android opened the installed app, which has no
  link to the browser — the bookmark offers « Enregistrer le fichier » after 8 s, and the screen
  says to pick it with « Importer un fichier ».

What was considered instead, so that it is not tried again:

| Way | Why not |
|---|---|
| By pseudo, from the server | the HTML of `/user/<pseudo>/collection` is an empty shell; the data comes from an API that refuses clients without the site's own headers and has a proof-of-work challenge. Pagivore does not imitate its client |
| An export of the site's | there is none |
| Copying the page's text into Pagivore | the list draws only the 10 to 20 editions on screen, and its text tells neither which volumes are held in a partial series nor two series of the same name apart |
| A button on their page | no browser lets a page script another site |
| A browser run on our server and shown in Pagivore | members' passwords would go through our server, and each session costs hundreds of MB. Refused by the owner |

The site does not load a collection in an automated browser, so no end-to-end test reads it live:
check by hand after a change to the collector. The steps follow Apple's and Google's help pages; they
are still to be walked through on a real iPhone and a real Android phone, as is a bookmark run while
signed in to Mangacollec.

## In the mobile app: signing in inside the app (#570)

In the app, Settings offers **« Se connecter à … et
importer »**: the source site opens in a window the app owns, the reader signs in as
usual, opens their library, and taps the **« Importer dans Librarius »** button pinned over
the page. The collector then runs in that page and hands the file straight back to the
app, which imports it with `POST /api/import/collected` — no bookmark, no download, no file
picker.

How the options compared:

| Option | Reads the signed-in page | Sends the file back | Verdict |
|---|---|---|---|
| `@capacitor/browser` (Custom Tabs, `SFSafariViewController`) — already a dependency | no: the system browser runs no script of ours | no | ✗ |
| A popup or iframe from the web app | no: the third-party origin is cross-origin | no | ✗ |
| A browser extension | yes | yes | one to build per browser, a store review each |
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
  single-page site such as Mangacollec can be tapped again (#714).
- The first `messageFromWebview` that holds a collected file closes the window and resolves
  with it; closing the window first resolves with nothing, and the screen stays as it was.
- Nothing about the session leaves the window: the collector reads the pages, the app only
  receives the rows it would have downloaded. The sites' terms of use apply as they do to
  the member — the import reads the reader's own library, at a reader's pace.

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

**Importing again completes** what is already there instead of skipping it: the author of a Babelio
file recorded family name first, the tier, the kind (the title is moved to an entry of the right
kind), the rating, the day added, the reading date and the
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
