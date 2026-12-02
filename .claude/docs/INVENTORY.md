# Inventory — repository audit

> Audit carried out on **2026-07-29** against `feb1a75`. It describes the code
> **as it is**, not as it ought to be. To be revised at the end of every milestone.

## Overview

The project is no longer a skeleton. The **eight screens** are wired to a live API of
**fourteen resources**, OIDC auth works end to end, CI/CD ships to k3s without downtime,
and **v0.3 and v0.4 are both closed**: series and volumes, page-level reading progress,
private ratings, editions, the annual goal, the timeline, normalised genres, a wishlist
that totals a budget, custom categories, personalised French release dates, a
reorderable dashboard, GDPR export and account deletion.

What is missing has moved with it. **Functional depth** is now the long tail the later
milestones carry — a catalog beyond books and manga, the screens a finished or abandoned
title should lead to, and eventually the social half. Authors have left that list at the
schema level ([#182](https://github.com/zelytra/Librarius/issues/182), V13): they are rows
now, followable and linked to their works, with an API (#196) and a page (#199) — portrait
or initials, bibliography, follow toggle, reached from a resolvable author name on Detail
and from a minimal search in Discover. The fourth
status itself has landed ([#163](https://github.com/zelytra/Librarius/issues/163), V11):
a title can be given up on, it keeps the page it was given up at, and it counts towards no
goal. **Quality** has its WCAG 2.1 AA pass (#78: contrast at the tokens, 44 px targets, axe-core in `e2e/tests/a11y.spec.ts`; a real screen reader still to run) — the desktop layout that used to sit beside it on
this list (debt #23) is cleared, all eight screens now reading the available width past
`--bp-tablet`, the same way the single locale left it on 2026-07-29, the interface shipping
in French and English. **Operations** is what only
the project owner can do: rotating the credentials still readable in the git history, wiring
the Alertmanager webhook, and running a restore and a rollback for real.

> **Environment**: `librarius.zelytra.fr` is a **staging** environment, not production.
> No production environment is open to date. That lowers the immediate criticality of the
> operational items below — without cancelling them: the repository is public and the
> instance is reachable from the Internet with open sign-up. Every one of those items
> becomes blocking again when production opens (v1.0 milestone).

## What works ✅

| Area | State |
|---|---|
| Monorepo | pnpm workspaces (`apps/web`) + Maven (`apps/api`), Node 24 / pnpm 9.15.9 / JDK 21 |
| Auth | Keycloak OIDC end to end — Dev Services in tests, realm imported in dev, `/auth` ingress in staging. Google and Apple as identity providers (#177), e-mail only (#538), configured by the `keycloak-setup` Job once their Secrets exist on the cluster — see debt #26. The sign-in pages now carry the app's own theme (`infra/helm/librarius/files/keycloak-theme/`), in French and English; putting it on the long-lived staging realm is a manual step, see debt #24 |
| Persistence | PostgreSQL + Panache + Flyway (13 migrations), Hibernate in `validate` mode |
| Catalog | `CatalogService` aggregates Open Library **and the BnF** (books) and AniList (manga), two-level cache Caffeine → `catalog_cache` (6 h / 12 h). Search on text, author, year, language, publisher or ISBN, each provider honouring what it indexes ([API](API.md#catalog-search)). A book search merges the two catalogues and survives either being down; a cold fetch holds a connection while the provider answers, capped at 4 of the 50 pooled ([ARCHITECTURE](ARCHITECTURE.md)) |
| Import | Booknode (scraping) + CSV + **Mangacollec** (the collection JSON saved from the site, `POST /api/import/mangacollec`, #448) + **the collector**: a bookmarklet that reads a Booknode or Babelio library from the reader's own signed-in browser and imports it through `POST /api/import/collected` — the path that works whatever the sites do to servers. Exposed in Settings. A CSV keeps the reading date apart from the day added (`Date Read` → `reading_progress.finished_at`, so the history, the goal and the monthly stats count it), reads `ISBN13` and the page count, and files "One Piece Tome 3" or Goodreads' "Title (Series, #3)" under its series. A background enricher completes imported editions — cover, ISBN, pages, publisher — from the catalog, preferring a French edition and refusing a different book (sequel, homonym) |
| API contract | OpenAPI generated at build time → orval TS client, `openapi-sync` CI gate |
| Screens | Home, Collection, Series, Author, Detail, Discover, Wishlist, Stats, Settings — **all wired to the live API** |
| Library views | Saved layouts of the library (`/api/views`, V33, #451): kind, shelf, sort incl. **manual** (drag with a handle — pointer events followed on the window, so a release anywhere ends it — or ← → buttons; the grid shows the order it is given, the view's order updated optimistically, and within each category when split by category, #486), series as blocks or flat, split by category (a series files under its volumes' most common category, or one set for the whole run on the Series screen). Infinite scroll on the library, to-read and wishlist lists (#450) |
| Reports & admin | Bug button on every screen (`shared/feedback/FeedbackButton`, dialog lazy-loaded) sending kind, text and the recent log (`diagnostics.ts`: screens visited, failed API calls, caught errors); uncaught web errors reported once per session, five at most; unexpected API errors recorded by `ServerErrorMapper`; `/admin` (realm role `admin`, #488) — a destination of the navigation for admins only (#496) — lists reports with their logs and a triage status, new / seen / handled / not relevant, filterable (#495, V37) — also readable and triaged by agents outside Keycloak through `/api/agent/feedback` behind an API key (#518) — and shows the monitoring — active now and per day, reports and errors per day, database and Keycloak status (#489–#491, V35, V36) |
| Readers, feed & profiles | `/people` opens on the feed of what followed members the caller may see finished, wished or reviewed, with five reactions, flat comments and the coming releases apart (#209, #210, V38); `/people/:id` is a member's profile — public surface for anyone, their reading behind the visibility gate, follow and block (#497). Reached from the side navigation and Home's header on a phone. A session that ends no longer redirects anywhere: the screen's sign-in prompt shows in place (#494). English is fetched on first use, French stays bundled |
| Half-star ratings | Ratings 0.5–5 by halves on titles, series and the bulk edit (V34, `@HalfStar`, #484): left half of a star gives half, arrows step by half; read-only `Stars` shows readers' and friends' halves |
| Social on a title | Detail lists the followed people who read, own or want the title, with their category (#452), and other communities' ratings — Open Library, AniList — next to members' reviews; an author page opens with their Wikipedia summary (#453) |
| PWA | `vite-plugin-pwa`, icons, `/auth` `/api` `/q` excluded from the navigation fallback |
| Mobile shell | `apps/mobile`: Capacitor 7 loading the `apps/web` build (`webDir`). Android project committed, built to a debug APK on every push/PR (`mobile` workflow) and to a signed release APK on tags once a keystore exists (`mobile-release`, not yet configured). No iOS project, no native sign-in ([MOBILE](MOBILE.md)) |
| Monitoring | Micrometer → `/q/metrics`, Prometheus + Grafana provisioned in compose, "Overview" dashboard |
| Alerting | 10 rules with runbooks (`infra/helm/librarius/files/`), evaluated on the cluster by a Prometheus + Alertmanager the chart deploys, and an `uptime` workflow probing the public URL from outside every 15 min. Notification from the cluster still waits on a webhook Secret, see debt #15 |
| Backups | Helm CronJob: daily `pg_dump` → gzip → AES-256 → S3-compatible bucket, 7/4/6 retention. **Off by default** — no bucket yet. The restore was drilled on staging data on 2026-11-21 (3 s, counts identical; it found and fixed a dump that a new pod's network policy refused), the S3 leg on the cluster still not, see debt #14 |
| CI/CD | Path-filtered workflows (lint, tests, images, docs) plus CodeQL and a dependency audit; push to `main` → build GHCR images + `helm upgrade` |
| User documentation | `docs/GUIDE.md` ([#81](https://github.com/zelytra/Librarius/issues/81)), in French, plus `docs/import-example.csv`. Reached from the README; **no entry point inside the app yet** — that is a code change, and it rides with the landing page ([#80](https://github.com/zelytra/Librarius/issues/80)) |

## Technical debt identified 🔧

### Front-end — critical

1. ~~**Inline styles everywhere.**~~ ✅ **Cleared on 2026-07-28**
   ([#32](https://github.com/zelytra/Librarius/issues/32)): one `.module.css` per screen and
   per shared component, all backed by `shared/styles/tokens.css`, which gained a type
   scale, radii, shadows, screen padding and the decorative tints. No hex colour, font or
   font size is hardcoded under `features/` any more; `style={{…}}` is left only where the
   value is computed at render time. The dark theme followed
   ([#42](https://github.com/zelytra/Librarius/issues/42), below).
2. ~~**No shared server state.**~~ ✅ **Cleared on 2026-07-28**
   ([#30](https://github.com/zelytra/Librarius/issues/30),
   [#31](https://github.com/zelytra/Librarius/issues/31)): every screen reads the API
   through the generated TanStack Query hooks, mutations invalidate with the generated key
   helpers, and **no `eslint-disable` on `exhaustive-deps` is left anywhere**. The four
   remaining `useEffect` do not fetch — a search debounce, a goal-form sync and the auth
   token bridge.
3. ~~**Inconsistent error and loading handling.**~~ ✅ **Cleared on 2026-07-28**
   ([#33](https://github.com/zelytra/Librarius/issues/33)): `Loading`, `ErrorState` and
   `EmptyState` live in `shared/ui/states.tsx` and every screen goes through them, so a
   failed call can no longer render as a silently empty screen. #33 covered the *screen*;
   the *actions* kept four ad hoc treatments of the same wait, three of them a button label
   swapped for an ellipsis and the fourth nothing at all. Finished on 2026-07-29
   ([#169](https://github.com/zelytra/Librarius/issues/169)): one indicator, two formats,
   an appearance delay, and no call site left drawing its own.
4. ~~**Incomplete i18n.**~~ ✅ **Cleared on 2026-07-28**
   ([#35](https://github.com/zelytra/Librarius/issues/35)): `fr.json` is 495 lines and
   `react/jsx-no-literals` fails the lint on a user-facing string left in the JSX.
   ✅ **A second locale followed on 2026-07-29**
   ([#77](https://github.com/zelytra/Librarius/issues/77)): `en.json` matches it key for
   key, and `src/i18n/locales.test.ts` keeps them matched — a key, a plural form or an
   interpolation slot present in one file and missing from the other fails the `web`
   workflow. The language follows the browser on a first visit and is chosen in Settings
   after that; `Intl` reads the same language, so the dates and the thousands separators
   move with the words. **What is left**: the API is not translated, so the strings it
   renders (`ImportException`, the built-in category names *Or* / *Argent* / *Bronze*) stay
   French on an English screen.
5. ~~**Tests almost non-existent.**~~ ✅ **Cleared on 2026-07-28** ([#36](https://github.com/zelytra/Librarius/issues/36)):
   167 tests across 16 files cover the eight application screens through MSW — nominal
   render, empty state, error state, missing session and the main interactions.
   Completed on 2026-07-28 by the Playwright suite
   ([#37](https://github.com/zelytra/Librarius/issues/37)): five journeys — Discover,
   Detail, wishlist, statistics, CSV import — run in `e2e/` against the full stack
   (PostgreSQL, Keycloak, API, web image) on every pull request.
6. ~~**`mockData.ts` still imported**~~ ✅ **Cleared on 2026-07-28**
   ([#34](https://github.com/zelytra/Librarius/issues/34)): `RANK_COLORS`/`RANK_ICONS` moved
   to `shared/ui/ranks.ts` and the file was deleted. The cover palette now has one
   definition (`shared/ui/coverPalette.ts`), so a title keeps the same colour on every
   screen.
23. ~~**No desktop layout: shell and navigation done on 2026-07-29, screens still to come.**~~
    ✅ **All eight screens closed on 2026-08-01.**
    The whole `src/` tree used to hold **one** `@media` query — a 380px tweak in
    `discover/fields.module.css` — and `AppShell` framed the app in a 440 × 900 card on
    every viewport, so a 1440px browser rendered a phone on an empty desk.
    [#171](https://github.com/zelytra/Librarius/issues/171) fixed the foundation: two
    breakpoints in `tokens.css` with the reasoning behind their values, the frame caps and
    the page width turned into tokens those two `@media` blocks redeclare, and a `Grid`
    primitive the screens can opt into.
    [#172](https://github.com/zelytra/Librarius/issues/172) then retired the bottom bar
    above 600px in favour of a persistent side navigation — a rail, then a 240px sidebar
    past `--bp-desktop` — mounted by width rather than hidden by CSS.
    [#173](https://github.com/zelytra/Librarius/issues/173) took Home and Collection on
    2026-08-01: Collection's flat grid and `SeriesList` opt into `Grid`'s two shapes instead
    of a fixed three-column track, and Home's two shelves swap their horizontal scroller for
    a wrapping row past `--bp-tablet`, the same `useViewportAtLeast` render decision
    `AppShell` already made for the navigation.
    [#175](https://github.com/zelytra/Librarius/issues/175) closed Detail, Series and
    Settings the same day: Detail's hero and stat strip stop stretching past a 640px reading
    measure, Series keeps that measure for its identity block but lets the volume grid use
    the full `--content-max` column the way Collection's grid does, and Settings' sections
    lay out in the `Grid` `panel` shape instead of one stacked column. None of the five
    screens added a breakpoint of their own — `--content-max` and the existing grid tokens
    did the work. One thing #175 found and did **not** fix: the `Grid` doc comment in
    `primitives.tsx` claims "a screen wanting a coarser grid overrides `--grid-cover-min` on
    its own element" — verified false in Chromium for a token declared only at `:root`.
    `--grid-panel-columns` is resolved (`var()` substituted) once, at `:root`, against
    `:root`'s own `--grid-panel-min`; a later override on a descendant changes what that
    descendant reads back for `--grid-panel-min` itself, but not the already-substituted
    token list it inherited, so the column count silently keeps using the 260px/124px
    default. Nobody had exercised the override before — Landing's `.cards`/`.features` never
    call for one. Settings ships on the untouched default; the doc comment still describes
    the trick as working and should be corrected the day something needs a genuine coarser
    grid.
    [#174](https://github.com/zelytra/Librarius/issues/174) closed the remaining three the
    same way: Discover's search field and advanced panel settle at the same 640px reading
    measure as Detail's hero, left-aligned above a results list that turns into an auto-fit
    `--grid-panel-columns` track past `--bp-tablet`; Wishlist's three priority buckets tile
    the same way instead of running the full window one at a time; and Stats wraps the
    annual goal, the counters, the genre breakdown and every timeline panel in one grid,
    the goal alone spanning every column as the banner it is meant to stay. None of the
    three declared `--grid-gap-y`/`--grid-gap-x` on `.results`/`.groups`/`.dashboard`
    directly, for the same reason Settings' `.sections` does not: `--grid-panel-columns` is
    only ever declared at `:root`, so a screen whose phone spacing predates the token (12px
    on Discover's results, 24px on Wishlist's buckets) sets its own flat `gap` instead of
    inheriting one that would have nudged it. No screen in the app added a breakpoint of its
    own to get here — eight for eight now read the available width past `--bp-tablet`.

### Back-end — moderate

7. ~~**No `series` table**~~ ✅ **Resolved on 2026-07-28**
   ([#43](https://github.com/zelytra/Librarius/issues/43),
   [#44](https://github.com/zelytra/Librarius/issues/44)): `V4__series.sql` adds `series`,
   `series_follow` and `work.series_id`, backfilled from the existing `series_title` values,
   and `/api/series` exposes the counters, the missing volumes and the follow.
   Left behind: `StatsResource.seriesCount` still counts distinct lower-cased titles rather
   than joining `series`; `work.series_title` still duplicates `series.title`; and
   `BookView` exposes `seriesTitle` without a `seriesId`, so the Detail screen resolves the
   link to a series by matching kind and title against `/api/series`
   ([#45](https://github.com/zelytra/Librarius/issues/45)).
8. ~~**`genres` is a `VARCHAR(512)`** treated as an atomic value in the stats~~
   ✅ **Resolved on 2026-07-28** ([#56](https://github.com/zelytra/Librarius/issues/56)):
   `V6__normalized_genres.sql` adds `genre`, `genre_alias` and `work_genre`, backfilled by
   splitting and folding the existing free-text values; the breakdown groups on the codes
   and `/api/library?genre=` filters on them. Left behind: `work.genres` still carries the
   raw wording for the front end, which shows it and does not yet offer the filter, and
   `sort=genre` still orders on that raw value.
9. ~~**Statistics computed in memory**~~ ✅ **Resolved on 2026-07-28**
   ([#40](https://github.com/zelytra/Librarius/issues/40)): three aggregate queries in
   `LibraryItemRepository` replace the in-memory fold, and the query count no longer
   depends on the size of the collection. One behaviour change: genres with equal counts
   are now ordered alphabetically rather than by insertion order, the old tie-break
   following a listing order that SQL cannot reproduce.
10. ~~**No pagination** on `GET /api/library` or `GET /api/wishlist`.~~
    ✅ **Cleared on 2026-07-28** ([#38](https://github.com/zelytra/Librarius/issues/38)):
    both return a `{ items, page, size, total }` envelope, and filter, sort and slice in
    the database — see [API](API.md#pagination).
11. **Tables planned but never created**: `library_item_rank` (the
    rank is a column, not a table — an acceptable simplification, worth documenting).
    ~~`upcoming_release`~~ ✅ **Created on 2026-07-29** ([#57](https://github.com/zelytra/Librarius/issues/57)):
    `V8__upcoming_release.sql`, read through `GET /api/releases/upcoming`.
    ~~`dashboard_layout`~~ ✅ **Created on 2026-07-29** ([#54](https://github.com/zelytra/Librarius/issues/54)):
    `V10__dashboard_layout.sql`, read through `GET /api/dashboard/layout`.
12. ~~**`HelloResource` is unauthenticated**~~ ✅ **Resolved on 2026-07-28** ([#41](https://github.com/zelytra/Librarius/issues/41)): the demo endpoint is gone, every resource is now authenticated.
25. ~~**`authors` is a `VARCHAR(512)`**: nothing links two works by the same person~~
    ✅ **Resolved on 2026-07-29** ([#182](https://github.com/zelytra/Librarius/issues/182)):
    `V13__author_entities.sql` adds `author`, `work_author` and `author_follow`, backfilled by
    splitting and folding the credit lines already stored, with `AuthorService` doing the same
    for every entry recorded afterwards. **Left behind**, the same debt the two moves before
    it left: `work.authors` still carries the raw credit line and `sort=author` still orders
    on it — one notch worse here, since `WorkRepository.findMatch` deduplicates works on that
    column, so dropping it needs another key for the work match and not merely a front end
    that has moved on. **Not attempted, deliberately**: relating two spellings that do not
    fold alike ("A. Damasio" / "Alain Damasio"), keeping "Damasio, Alain" in one piece, or
    telling two writers of one name apart. `author.provider` / `provider_ref` is where that
    would land and nothing fills it — `work.provider_ref` (V12) identifies the work, not the
    person who wrote it.

### Defects fixed since the audit ✅

- **Dark theme unreadable, no system preference**
  ([#42](https://github.com/zelytra/Librarius/issues/42), 2026-07-28): the palette blocks
  described the light themes only, so `nuit` inherited pale tints and invisible shadows.
  The dark palette now redeclares the whole set, the secondary text tokens were retuned to
  clear 4.5:1 on every palette, a **Système** theme follows `prefers-color-scheme`, and a
  boot script in `index.html` applies the palette before the first paint. Two carry-overs
  from #32 went with it: the Collection rank medal was clipped by its cover, and Detail's
  back button sat on a fixed white panel.
- **Data isolation untested** ([#39](https://github.com/zelytra/Librarius/issues/39),
  2026-07-28): every user-scoped resource is now exercised with two accounts, including
  the fact that someone else's identifier must answer 404 and not 403.
- **Reading goal creation broken** ([#88](https://github.com/zelytra/Librarius/issues/88),
  2026-07-28): `GoalResource.upsert` persisted the entity before setting `target_count`, a
  NOT NULL column — `PUT /api/goals/{year}` returned 500 for a year with no goal yet. Never
  caught, for lack of a test and for lack of a screen exposing the feature. Surfaced by the
  isolation tests.
- **Reading dates never written** ([#50](https://github.com/zelytra/Librarius/issues/50),
  2026-07-28): `reading_progress.started_at` and `finished_at` existed in the schema and in
  the business rules ([PRODUCT](PRODUCT.md) § 6.2) since the first migration, and
  `PUT /api/library/{id}/progress` never set either of them. Nothing read them, so nothing
  reported it — until the annual goal needed to know which year a title was finished in.
- **Wishlist sorted alphabetically instead of by urgency**
  ([#114](https://github.com/zelytra/Librarius/issues/114), 2026-07-28): the priority is
  stored as its name, so `order by priority` yielded `PRIORITY, SOMEDAY, SOON` and put the
  wishes with no date attached ahead of the next purchases. The ordering now maps the
  column to `WishPriority.rank`. Spotted while adding pagination (#38) and kept as its own
  issue rather than changed silently under an unrelated title.

### Front-end dependencies

20. **Two advisories are left on the toolchain, both blocked upstream.**
    [#109](https://github.com/zelytra/Librarius/issues/109) and
    [#133](https://github.com/zelytra/Librarius/issues/133) took `pnpm audit --prod` from
    one accepted high to nothing at all, with no entry left in
    `pnpm.auditConfig.ignoreGhsas`, and the dev tree from twelve findings to two. What is
    left is GHSA-mh99-v99m-4gvg on `brace-expansion` 1.1.16, reached twice through
    eslint 9 → minimatch 3. It cannot be fixed in place: the patch exists only on the 5.x
    line, and minimatch 3 pins `^1.1.7`. eslint 10 drops minimatch 3, but
    `eslint-plugin-react` still peers on `eslint ^9.7` — and that plugin carries
    `react/jsx-no-literals`, the guard that keeps user-facing copy out of the JSX, so it
    cannot simply be dropped. Same shape as the `typescript` 7 blocker, which is still
    waiting on typescript-eslint. Both are pure build-time trees: no advisory reaches the
    browser bundle.

### Operations

*Criticality assessed for a staging environment; every line below becomes blocking when
production opens.*

13. **Database and Keycloak credentials exposed in the git history**
    (`infra/helm/librarius/values.yaml`, a **public repository**). The chart now reads
    them from Kubernetes Secrets, ships no default value, and a `gitleaks` job blocks any
    comeback — but the old values remain readable in the history and the instance is
    reachable from the Internet: the exposure only closes once they are **rotated on the
    cluster**. Procedure in `docs/DEPLOYMENT.md`.
14. **PostgreSQL backups: mechanism shipped, restore never exercised.** The chart carries a
    daily CronJob (`pg_dump` → gzip → AES-256 → S3-compatible bucket, 7/4/6 retention),
    **off by default** until a bucket and its credentials exist. The chain is tested end to
    end against a throwaway PostgreSQL and SeaweedFS (`infra/backup/verify.sh`), and the restore
    procedure is written down in `docs/DEPLOYMENT.md` — but it has never been run against
    the cluster. The archive now covers **both** databases: the library and the Keycloak
    accounts every row is keyed on ([#155](https://github.com/zelytra/Librarius/issues/155)),
    and `verify.sh` asserts that a subject identifier still resolves to its account after a
    restore into a blank instance.
    [#59](https://github.com/zelytra/Librarius/issues/59) stays open until a real restore is
    done.
15. **Alerting: running, and half of it still needs a Secret.** The chart now deploys
    **Prometheus + Alertmanager** in the `librarius` namespace (two pods, no CRD, no
    cluster-scoped RBAC, 30 m of CPU requests measured against 4 m of real use), evaluating
    the ten rules — which moved to `infra/helm/librarius/files/librarius.rules.yml` so that
    Helm and the compose stack read the same file. `infra/alerting/fire-drill.sh` runs the
    chart's own rendered configuration against a fake API and **fires alerts for real**:
    `LibrariusApiHighErrorRate`, `LibrariusApiSlowResponses` and `LibrariusApiDown` were all
    delivered to a webhook, runbook annotation included.
    What is still open: the in-cluster Alertmanager notifies **nothing** until a Secret
    holding a webhook URL exists — a manual step, procedure in `docs/DEPLOYMENT.md`. Until
    then the working channel is `.github/workflows/uptime.yml`, which probes the public URL
    from a GitHub runner every 15 min and opens an issue; it needs no secret, and it is the
    only path that survives the cluster itself failing. Still absent: kube-state-metrics and
    cert-manager metrics, so the PVC, CrashLoopBackOff, TLS and backup rules cannot fire
    in-cluster (both need cluster-scoped RBAC the chart deliberately does not ask for).
    [#60](https://github.com/zelytra/Librarius/issues/60) stays open until a notification
    has been received from the cluster and seven quiet days observed.
16. ~~**Zero-downtime rollout shipped, never exercised.**~~ ✅ **Exercised on 2026-07-28**
    ([#64](https://github.com/zelytra/Librarius/issues/64)). Both deployments roll
    (`maxSurge: 1`, `maxUnavailable: 0`) on requests cut to measured usage, with a
    `startupProbe`, `preStop` pauses and disruption budgets. A forced restart of `web` and
    `api` together completed in **21 s**, `kubectl` reporting `1 old replicas are pending
    termination` — the replacement was serving before the outgoing pod left. An external
    probe polling `/` and `/api/me` every ~3 s over the whole window recorded **124
    samples, 124× `200` and 124× `401`, no 5xx and no connection error**. The `Recreate`
    outage it replaces measured 11 s (web) and 31 s (api).
17. **Rollback never exercised.** A `vX.Y.Z` tag now publishes `X.Y.Z` / `X.Y` / `X`
    images, aligns the chart and generates the changelog (`release.yml`), and the
    `helm rollback` procedure is written down in `docs/DEPLOYMENT.md` — but it has never
    been run against the cluster, so the procedure is documented, not proven. See
    [#63](https://github.com/zelytra/Librarius/issues/63).
18. ~~🔴 **Continuous deployment has been broken since 1 July 2026**~~ ✅ **Fixed on
    2026-07-28** ([#85](https://github.com/zelytra/Librarius/issues/85)): `cd.yml` failed on
    rejected Kubernetes credentials (401 on the first `kubectl`); moving every Librarius
    resource into its own `librarius` namespace settled it. **Eight consecutive green
    deployments** since. The workflow now opens an issue by itself when a deployment fails,
    and serialises runs (`concurrency: cd`).
    What this episode says about debt #15 stands: the breakage lasted four weeks and was
    found by triggering a release, not by an alert.
19. ~~**Image pulls depended on a credential that dies with the workflow run.**~~
    ✅ **Cleared on 2026-07-28** ([#136](https://github.com/zelytra/Librarius/issues/136)):
    `cd.yml` used to write a `ghcr-pull` Secret from its own `GITHUB_TOKEN`, revoked as
    soon as the run ended, so a pod scheduled late pulled with a dead credential —
    `ImagePullBackOff` on a sound release ([#125](https://github.com/zelytra/Librarius/issues/125)).
    Both GHCR packages are public, so the chart now carries **no `imagePullSecrets` at
    all** and the kubelet pulls anonymously, whenever it is scheduled. `cd.yml` asserts
    that anonymous pull before touching the cluster, and prints the pod events when a
    rollout fails, so an unschedulable pod stops being reported as an auth error.
    The trade-off and the private-registry fallback are in `docs/DEPLOYMENT.md`.
21. **Account deletion has never met a real Keycloak.** `DELETE /api/me` erases the
    library rows and then asks Keycloak to delete the account itself, but that second half
    is only ever exercised against a CDI stand-in: the tests have no admin client, and the
    cluster has no service account for one. A deletion that leaves the Keycloak account
    behind is a GDPR failure that nothing currently detects.
    [#73](https://github.com/zelytra/Librarius/issues/73) stays open until the service
    account exists and one real deletion has been run, procedure in `docs/DEPLOYMENT.md`
    § "Account deletion".
22. 🔴 **The stack cannot scale out: the node has no CPU requests left for it.** The chart
    now carries a `HorizontalPodAutoscaler` for `web` and `api`
    (`autoscaling.enabled`, max 2 replicas, 70% of the request), and it ships **off** —
    which is a statement about `zeserver`, not a preference. Its 4000m of allocatable CPU
    are 3805m committed before anything scales, most of it by five unrelated stacks in
    `default` requesting ~3500m for well under 100m of use. A second `api` pod costs 100m
    and fits with 95m to spare; the surge pod of a release **on top of it** needs 100m more
    and does not. The site would stay up (`maxUnavailable: 0`) while the rollout sat in
    `Pending` — [#125](https://github.com/zelytra/Librarius/issues/125) without the outage.
    Freeing that capacity is a cluster-sizing decision for the maintainer, not something the
    chart can size around.
    Sized deliberately alongside it, and shipped **on**: the PostgreSQL connection budget.
    One instance serves the API, Keycloak and the backup job, and the two defaults
    overcommitted it on their own — Agroal's 50 per pod and **Keycloak's 100**. The chart
    now states all three numbers (`api.datasource.maxSize: 25`,
    `keycloak.dbPoolMaxSize: 15`, `postgres.maxConnections: 100`) so that a pool exhausts by
    *waiting* rather than by PostgreSQL refusing the connection — a 5xx that is invisible
    until `LibrariusApiHighErrorRate` fires, since nothing publishes a pool metric
    ([#132](https://github.com/zelytra/Librarius/issues/132)).
    Accepted rather than fixed: `catalog/RateLimiter.java` counts in memory per instance, so
    2 replicas mean 60 calls a minute and 1000 a day per caller instead of 30 and 500, and 8
    concurrent outbound provider fetches instead of 4. Bounded and known; the alternative is
    Redis. `api.catalogRateLimit.*` holds the aggregate exactly for whoever disagrees.
    **Nothing here has been exercised**: no HPA has ever existed on the cluster,
    metrics-server is assumed present because k3s bundles one and has *not* been confirmed,
    no second `api` pod has ever been scheduled, and the k6 load test
    (`infra/loadtest/librarius-load.js`, which encodes the target as thresholds) has never
    been run. [#187](https://github.com/zelytra/Librarius/issues/187) stays open on all of
    it.
24. **The login theme is built and shipped; staging has not been told to use it.** The
    `librarius` login theme is in the chart, mounted from a ConfigMap, and rendered on every
    pull request that touches it — `.github/workflows/keycloak-theme.yml` serves it from the
    pinned Keycloak image and reads the page back, in both locales. What reaches an existing
    environment is the other half: the theme is chosen by the **realm**, the realm is
    imported once on an empty database, and `librarius.zelytra.fr` was created long before
    this. So the files are on the cluster and the page is still stock Keycloak until
    somebody runs the `kcadm` call in `docs/DEPLOYMENT.md`
    § "Changing the realm of a running Keycloak".
    Two consequences worth carrying: the same is true of **every** future realm edit — a
    redirect URI, a locale, a required action — and the sign-in page's palette is a
    **hand-copy** of `apps/web/src/shared/styles/tokens.css` with nothing checking the two
    against each other, because a Keycloak theme cannot read the web bundle.
    [#176](https://github.com/zelytra/Librarius/issues/176) is not met until the page on
    `librarius.zelytra.fr` is the themed one.

26. **Google and Apple sign-in is shipped and has never met Google or Apple.** The chart
    configures both identity providers from Secrets that only the owner can create (a Google
    Cloud OAuth client, an Apple Developer Services ID and key), so neither is on staging
    yet. What is proven: the rendered `keycloak-setup` Job runs twice on the pinned Keycloak
    image carrying the Apple extension (`infra/keycloak/check-identity-providers.sh`), and a
    first brokered sign-in against a stand-in OIDC provider on Keycloak 25.0.6 created an
    account with no form and a token carrying only `sub`, `email` and `preferred_username`.
    What is not: a real Google or Apple round trip, and Apple's `form_post` callback.
    [#177](https://github.com/zelytra/Librarius/issues/177) is met on the code side; the
    first real sign-in through each closes this item.

## Functional gaps vs the vision 📋

| Expected (docs/ARCHITECTURE.md) | Reality |
|---|---|
| Multiple editions per work | ✅ `GET /api/works/{id}/editions` and the "Autres éditions" section of the Detail screen compare them and switch the collection row onto one. The 1→N only became real when entries started being matched against the catalog instead of founding a work each — before that a work never held two editions. Missing: enriching the list from the providers ([#197](https://github.com/zelytra/Librarius/issues/197)). `work` now carries the `provider` / `provider_ref` a provider has to be asked with, and an entry added from Discover keeps it ([#184](https://github.com/zelytra/Librarius/issues/184), V12) — and since 2026-11 Open Library search results carry their work key, so a book added from Discover is enriched with Open Library's other printings. Everything entered before that has no reference and cannot be given one ([API](API.md) gap A12) |
| Upcoming **French** releases | ✅ `GET /api/releases/upcoming` ([#57](https://github.com/zelytra/Librarius/issues/57)) joins the caller's stake (owned/wished/followed series) against `upcoming_release`, labelling the market (FR/JP/EN), the date precision and the source of every announcement. `GET /api/catalog/upcoming` (generic provider trends) still exists but the Home screen no longer reads it. An admin enters a checked French date on the Series screen (`POST /api/admin/releases`, [#614](https://github.com/zelytra/Librarius/issues/614)) — still no free API of French dates; the Series and Author screens list their own announcements (`seriesId`, `authorId`) |
| Reorderable/hideable Home | ✅ "Personnaliser l'accueil" panel on Home, backed by `dashboard_layout` (#54) |
| Reading progress | ✅ Current page or percentage, each derived from the other, start and finish dates, progress bar on the detail screen and on the "resume reading" carousel |
| Reading goals | ✅ Set in Settings, gauged on Home and summarised on Stats (#50) |
| Custom categories | ✅ `/categories` creates, renames and deletes them; the Collection's shelf row is built from the user's categories and no longer names the three built-ins ([#51](https://github.com/zelytra/Librarius/issues/51)). The Detail screen and the end-of-reading sheet now offer the same full list, painted in the colours the server stores ([#164](https://github.com/zelytra/Librarius/issues/164)), so a custom category is assignable to a title. Missing: reordering (`sort_order` is always 100) and a colour picker |
| Notifications | ✅ The in-app bell (#516), with `RELEASE` for a volume announced for a followed series or author ([#615](https://github.com/zelytra/Librarius/issues/615)). Push through FCM, opt-in per category — releases at D-7 and on the day, a top-priority wish released today, the monthly goal reminder ([#69](https://github.com/zelytra/Librarius/issues/69)): sends nothing until the `librarius-fcm-service-account` Secret and the app's `google-services.json` exist, not yet received on a real device; iOS needs [#617](https://github.com/zelytra/Librarius/issues/617). No email |
| Preferences across devices | ✅ Theme, bottom bar, opening shelf and sheet theme follow the account (`app_user.preferences`, [#613](https://github.com/zelytra/Librarius/issues/613)); the language already did (`locale`) |
| Series / volumes | ✅ `/series/:id` and the Series view of the collection. Missing: a `wished` flag on a volume (the marker is session-local), volume covers, and ordering the series by most recently added — none of the three exists in the API payloads |
| Export / account deletion | ✅ `GET /api/export` (CSV/JSON, asynchronous) and `DELETE /api/me`, both exposed in Settings ([#72](https://github.com/zelytra/Librarius/issues/72), [#73](https://github.com/zelytra/Librarius/issues/73)). Left: the Keycloak side of the deletion is only exercised against a CDI stand-in — see debt #21 |
| Multilingual | ✅ French and English, complete and locked to each other by a test ([#77](https://github.com/zelytra/Librarius/issues/77)). Missing: the API, which has no notion of the caller's language and answers in French |
| Native mobile | `apps/mobile` bootstrapped ([#67](https://github.com/zelytra/Librarius/issues/67)): a Capacitor shell over the **web bundle**, no duplicated code. Android project committed and built to a debug APK by CI ([#70](https://github.com/zelytra/Librarius/issues/70)); release signing wired but blocked on a keystore nobody has created yet, no iOS project, and **sign-in does not work inside the container** — see [MOBILE](MOBILE.md) |

## Security — items to address

- Credentials exposed in the history, awaiting rotation (see debt #13).
- `quarkus.http.cors.origins=http://localhost:5173` hardcoded: check the configuration of
  the deployed environment (the web app is served by the same host, so same-origin — to be
  confirmed).
- ~~Swagger UI publicly exposed~~ ✅ **Resolved on 2026-07-28** ([#62](https://github.com/zelytra/Librarius/issues/62)): Swagger UI is back to its default (dev and test only), and `/q` is no longer routed by the ingress.
- Keycloak sign-up is **open** on the imported realm: anyone can create an account on
  `librarius.zelytra.fr`. Deliberate or not? To be decided.
- The Booknode import is scraping of a third-party site: a fragile and legally grey
  dependency, to be documented (terms of use) and isolated behind a feature flag.
- ~~No rate limiting on `/api/catalog/search`~~ ✅ **Resolved on 2026-07-28**
  ([#61](https://github.com/zelytra/Librarius/issues/61)): `catalog/RateLimiter` caps what
  one caller can spend of the shared provider quota, and answers 429 past it.

## Repository metrics

| Indicator | Value |
|---|---|
| Java classes (main) | 91 |
| Java tests | 42 files |
| Front-end files (src) | 83 |
| Front-end tests | 22 files, 237 tests |
| Flyway migrations | 10 |
| REST endpoints exposed | 40 (14 resources) |
| Locales | 2 (fr, en) |
| CI workflows | 16 |

> Counted on 2026-07-29 against `feb1a75`, the commit that closed v0.4. The commands
> behind them, so the next audit measures the same thing:
>
> ```bash
> find apps/api/src/main/java -name '*.java' | wc -l          # Java classes
> find apps/api/src/test/java -name '*.java' | wc -l          # Java test files
> find apps/web/src -name '*.ts' -o -name '*.tsx' | wc -l     # front-end files
> grep -rhoE '^\s*(test|it)\(' apps/web/src --include='*.test.ts*' | wc -l
> grep -rhcE '@(GET|POST|PUT|DELETE)$' apps/api/src/main/java/zelytra/librarius/web/*.java
> ```
