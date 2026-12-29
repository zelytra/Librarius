# Technical architecture — Librarius

> Complements `docs/ARCHITECTURE.md` (the public documentation) with the detail you
> actually need to work in the code. Describes what exists, then the changes already
> decided on.

## 1. Overview

```text
Browser (React 19 PWA)
   │  OIDC Authorization Code + PKCE (react-oidc-context)
   ├──────────────► Keycloak  (librarius realm)
   │                    ▲ JWT validation (JWKS)
   │  Bearer JWT        │
   └──────────────► Quarkus 4 / Java 21 API ──► PostgreSQL 16 (Flyway + Panache)
                          │
                          ├──► Open Library  (REST, books)
                          ├──► BnF           (SRU/XML, books)
                          └──► AniList       (GraphQL, manga)
```

On the deployed environment, **a single host** `librarius.zelytra.fr` sits behind Traefik:
`/auth` → Keycloak · `/api` → API · `/` → nginx (the PWA). `/q` (health, metrics) is not routed by the ingress: the kubelet probes hit the pod directly, and **a Prometheus the chart can deploy in the same namespace** (off by default, #727) scrapes `librarius-api:8080/q/metrics` from inside the cluster — no RBAC, no CRD, one Service DNS name. It evaluates `infra/helm/librarius/files/librarius.rules.yml` and posts to an Alertmanager next to it.
The front end and the API are therefore *same-origin*: no CORS preflight. The CORS filter
still runs, though: browsers send an `Origin` header on every write, so
`quarkus.http.cors.methods` must list each method the client sends — `PATCH` included, which
only the profile save uses and whose absence refused it with a 403 (#459, `CorsTest`).

Alerting is wanted on production only (#727): `.github/workflows/uptime.yml` watches `https://pagivore.fr` from a GitHub runner — the only path that still works when the cluster is what broke — and opens an issue when it stops answering. The chart's in-cluster Prometheus + Alertmanager pair ships **off** (`monitoring.enabled: false`): production has no room for it and staging does not need it; `docs/DEPLOYMENT.md` § "Alerting" has how to turn it on. The Prometheus and Grafana in `infra/docker-compose.yml` remain local-only.

> `librarius.zelytra.fr` is a **staging** environment. No production environment is open to
> date; it is targeted for the v1.0 milestone.

## 2. Frontend — `apps/web`

### Layout

```text
src/
  api/generated/librarius.ts   # orval client — GENERATED, do not edit
  app/AppShell.tsx             # layout + <Outlet/>; BottomNav.tsx (phone) and SideNav.tsx
                               # (wide viewport) over the destinations in navigation.ts
  auth/oidc.ts                 # OIDC configuration (browser origin or native scheme)
  features/<screen>/           # one page per screen, self-contained
  shared/
    api.ts                     # useApiAuth() → { authed, loading, login }
    apiClient.ts               # fetch mutator behind the generated hooks (token, 401 renewal)
    authToken.ts               # session mirrored out of React, read by apiClient
    AuthTokenBridge.tsx        # publishes the OIDC session into authToken
    queryClient.ts             # shared React Query configuration
    LoginGate.tsx              # per-screen authentication guard
    theme/                     # ThemeProvider, themes.ts, context.ts
    styles/                    # tokens.css (CSS variables), global.css
    ui/                        # Icon, Cover, coverPalette.ts, ranks.ts, breakpoints.ts,
                               # primitives (Screen, Grid, Button, Chip, Segmented, EmptyState…)
  i18n/                        # i18next + locales/fr.json
```

### Current conventions

- **Routing**: `react-router` v8, routes declared in `App.tsx`, all children of
  `AppShell`. The `*` fallback goes to Home. Declarative mode only — `BrowserRouter`
  plus `<Routes>`, no data router, no loader, no action. Import from `react-router`:
  the `react-router-dom` re-export package no longer exists in v8.
- **Authentication**: every screen wraps its content in `<LoginGate>`. The bearer token is
  attached in one place, by `shared/apiClient.ts`; screens never handle it. On a 401 that
  client renews the session and replays the request once before falling back to sign-in.
  `AuthTokenBridge` mirrors the OIDC session into `shared/authToken.ts`, which the client
  reads — it is not a component and cannot call `useAuth()`. Both of the gate's waiting
  branches — session being resolved, session missing — render the same branded welcome
  block, not plain text ([#170](https://github.com/zelytra/Librarius/issues/170)).
- **Waiting**: `<Loading>` (`shared/ui/states.tsx`) is the only thing in the app that draws
  a wait, in two formats — `large` for a screen with nothing to show, `compact` for an
  action in flight — and it owns the two thresholds that keep a fast answer from flashing
  anything (`LOADING_DELAY_MS`, `LOADING_MIN_VISIBLE_MS`). A screen mounts it and unmounts
  it; an action leaves it mounted and passes its mutation's `isPending`, which is what lets
  the minimum visible duration outlive the end of the wait. Its animated mark is a
  placeholder for the logo animation planned later: replacing it is that component plus one
  CSS rule ([#169](https://github.com/zelytra/Librarius/issues/169)).
- **API calls**: React Query hooks generated by orval (`useGetApiLibrary`,
  `usePostApiWishlist`, …). **Never fetch from a `useEffect`.** After a mutation,
  invalidate the queries it affects — a title added in Discover has to show up in
  Collection, Home and the counters.
- **Query keys**: use the generated helpers (`getGetApiLibraryQueryKey()`), never a
  hand-written string, so a change of route does not silently break invalidation.
- **Theme**: CSS variables (`--ink`, `--surface`, `--accent`, `--line`, `--muted`,
  `--faint`) defined in `tokens.css` and switched by `ThemeProvider`. `data-theme` on
  `<html>` always carries a resolved palette — `creme`, `sauge`, `rose` or `nuit`; the
  `systeme` preference is resolved against `prefers-color-scheme`. A token consumed on a
  themed surface belongs in a palette block, `nuit` included: one declared only in the
  light base falls through to a light value on a dark background. Status colours (#522):
  `--success`, `--warning`, `--danger` (fills), their `-soft` backgrounds and `-ink` texts, and
  `--on-danger` — the muted `--rose` and the sage accent are not a red or a green;
  `statusColors.test.ts` checks hue, saturation and AA contrast per palette. The boot script in
  `index.html` applies the palette before the first paint and must stay in step with
  `shared/theme/themes.ts`.
- **The sign-in page is themed from a copy of those values**
  ([#176](https://github.com/zelytra/Librarius/issues/176)). Signing in navigates the whole
  browser to Keycloak, which serves its own pages from its own process and cannot read a
  line of the web bundle, so `infra/helm/librarius/files/keycloak-theme/` restates the
  colours, radii and typefaces it needs. **Nothing checks the two against each other:
  change a value in `tokens.css` and change it there in the same commit**, or the sign-in
  page keeps last year's palette. Its own header says so.
  Two of the four palettes are reproduced, not four: `creme`, `sauge`, `rose` and `nuit`
  are stored in `localStorage` under the app's origin, which Keycloak has no access to.
  What it can read is `prefers-color-scheme`, so it resolves exactly as the *Système*
  setting does — `creme`, or `nuit` on a system asking for dark.
- **Styling**: one `.module.css` per screen and per shared component, always through the
  tokens — type scale (`--fs-*`), radii (`--radius-*`), shadows (`--shadow-*`), decorative
  tints (`--tint-*`), screen padding (`--screen-pad-*`). `style={{…}}` is reserved for
  genuinely dynamic values: a colour derived from a title, a computed width, a gauge
  percentage.
- **Motion** ([#683](https://github.com/zelytra/Librarius/issues/683)): every transition and
  every animation that plays once is timed with `--motion-duration-*` (`instant` for a press,
  `fast` for a state change, `base` for an entrance, `slow` for a value drawn, `deliberate`
  for a staged moment) and `--motion-ease-*` (`standard`, `decelerate` for an entrance,
  `accelerate` for an exit, `spring` for a confirming overshoot). `motion.test.ts` scans every
  stylesheet and fails on a hard-coded duration or easing; loops (spinner, shimmer) are
  exempt. **Reduced motion is one rule in `global.css`**, which stills every animation,
  transition and smooth scroll at once: a component needs no `prefers-reduced-motion` block
  of its own. Screens: `usePageTransition` (`app/pageTransition.ts`) sets `data-enter` on the
  shell's `<main>` when the path changes — `forward` rises and fades in, `back` only fades so
  the restored scroll (#600) does not slide; a query-string change and the first screen are
  not animated (#684). Dialogs: the entrance lives in `shared/ui/dialog.module.css`, so every
  dialog composing it arrives the same way (#685).
- **Layout and breakpoints** ([#171](https://github.com/zelytra/Librarius/issues/171)):
  two widths, `--bp-tablet` (600px) and `--bp-desktop` (1120px), both measured against the
  app's own cover column rather than a device catalogue — the reasoning is written out in
  the layout block of `tokens.css`. **The two `@media` rules at the end of that file are
  the only place in `src/` that names a viewport width**: they redeclare layout tokens
  (`--screen-pad-x`, `--content-max`, `--app-max-*`, `--grid-*-columns`), and every
  component reads those tokens unconditionally, so adding a screen never means adding a
  breakpoint. `tokens.css` holds layout, never a palette; a media query redeclaring a
  themed token would collide with the `[data-theme]` blocks it sits next to.
  `shared/ui/breakpoints.ts` mirrors the two numbers for the cases only JS can answer —
  *which* component to render at a width, rather than how to draw it — and
  `breakpoints.test.ts` fails if the two halves drift apart. `useViewportAtLeast()` there
  is that decision as a hook: `AppShell` was its first caller (which navigation to mount),
  and Home and Collection followed for the same reason applied to a shelf or a chip row
  ([#173](https://github.com/zelytra/Librarius/issues/173)) — a horizontal scroller
  becoming a wrapping row is a shape change no track-size token can express, so it stays a
  render decision rather than a media query added to the component.
  `Screen` (`shared/ui/primitives.tsx`) is the container: it owns the page padding, the
  `--content-max` cap and the centring, so a screen widens without being touched. `Grid`
  is opt-in, in two shapes — `cover` for a grid of covers, `panel` for a row of cards —
  and never declares a column count: below the tablet breakpoint the track list is the
  fixed one each screen already draws, above it the browser fits as many columns as the
  width holds. Collection's flat view and `SeriesList` (its Series view) are its first
  adopters: `cover` for the tile grid, `panel` for the run cards, both keeping their own
  gap value where the shared `--grid-gap-*` rhythm is tuned for covers rather than a
  taller card.
- **Navigation** ([#172](https://github.com/zelytra/Librarius/issues/172)): exactly one
  navigation is mounted, chosen by width rather than hidden by CSS — `BottomNav` below
  `--bp-tablet`, `SideNav` from it up. Both read `app/navigation.ts`, so a destination is
  declared once; only the side navigation carries Settings. `SideNav` has two forms and
  draws neither: `--nav-side-*` is an 88px rail between the breakpoints and the 240px
  sidebar `--bp-desktop` was measured for. `HIDDEN_NAV_PREFIXES` (detail, series,
  settings) applies to the bottom bar alone — the side navigation is persistent, since
  hiding it would shift the page sideways and leave browser-back as the only way out.

  The active destination is styled from the `aria-current="page"` that `NavLink` already
  sets, not from a class of its own, so what is seen and what is announced cannot drift.
- **Icons**: `<Icon name="arrow_back" />` (`shared/ui/Icon.tsx`) draws from a self-hosted
  Material Symbols Rounded subset — `shared/ui/iconSubset.ts` maps each name to its
  Private Use Area code point, `shared/styles/fonts/material-symbols-subset.woff2` holds
  only those glyphs (4.6 kB against the 407 kB full family, [#161](https://github.com/zelytra/Librarius/issues/161)). Adding an icon: add its
  name and code point to `iconSubset.ts`, then `pnpm --filter @librarius/web
  generate:icon-font` and commit the regenerated font — same shape as `gen:api`, a
  generated artifact that is never hand-edited. A name missing from that table throws
  under Vitest rather than silently rendering a blank glyph.
- **Home-screen icons**: the four PNGs the manifest and `apple-touch-icon` point at
  (`public/pwa-*.png`, `public/apple-touch-icon.png`) are rendered from `public/favicon.svg`
  and `icons/*.svg` by `pnpm --filter @librarius/web generate:pwa-icons` — never hand-edited.
  `src/pwa/icons.test.ts` fails on a blank fill, a transparent iOS or maskable icon, or a mark
  outside the maskable safe zone ([#795](https://github.com/zelytra/Librarius/issues/795)).

### Decided changes

1. ~~**TanStack Query** for server state~~ — done
   ([#30](https://github.com/zelytra/Librarius/issues/30)).
2. ~~**Move inline styles out** into CSS Modules backed by the tokens~~ — done
   ([#32](https://github.com/zelytra/Librarius/issues/32)).
3. ~~**A single colour factory**~~ — done
   ([#34](https://github.com/zelytra/Librarius/issues/34)): `PALETTE` and `colorFor()` live
   in `shared/ui/coverPalette.ts`, the three near-duplicate covers in a single `<Cover>`.
4. ~~**Authentication interceptor**~~ — done ([#31](https://github.com/zelytra/Librarius/issues/31)), shipped alongside the React Query move.
5. **Error boundary** plus shared `<Loading>`, `<ErrorState>` and `<EmptyState>` components.

## 3. Backend — `apps/api`

### Layout

```text
zelytra/librarius/
  domain/               # Panache entities + enums (Kind {BOOK,MANGA,COMIC,GRAPHIC_NOVEL,AUDIOBOOK,POETRY}, LibraryStatus, WishPriority, GoalUnit)
    repository/         # PanacheRepositoryBase, every query scoped to the user
  web/                  # JAX-RS resources + ApiDtos (records) + exception mappers
  catalog/              # CatalogProvider (SPI), CatalogService (aggregation),
                        # CatalogCache + CatalogCacheStore (Caffeine → PostgreSQL)
    provider/           # OpenLibraryProvider/Client + BnfProvider/Client (books),
                        # AniListProvider/Client (manga)
  imports/              # LibraryImporter (SPI), Booknode, Babelio, CSV, ImportService,
                        # ArchiveImportService (restores a JSON export)
  export/               # ExportService (JSON + CSV), ExportCsv, ExportJobs (deferred)
  account/              # AccountDeletionService, AccountEraser, KeycloakAccountDeleter
  genre/                # GenreNormalizer + GenreService — free text → the shared genre rows
  author/               # AuthorNormalizer + AuthorService — free text → author rows,
                        #   plus the name search, bibliography and follow behind /api/authors
  series/SeriesService  # a series seen through one user's collection
  stats/StatsService    # counters, annual goal and reading timeline
  wishlist/             # WishlistService — the writes spanning two tables
  security/CurrentUser  # resolves the Keycloak "sub" → AppUser (JIT creation)
```

### Structural points

- **User scoping**: `CurrentUser.id()` returns the `sub` from the JWT; the `AppUser` is
  created *just in time* on the first call, with `insert … on conflict (id) do nothing` then a
  read: a first sign-in sends several requests at once, and they must not race (#721). **Every ownership query filters on `user_id`** —
  that is the only isolation barrier, there is no PostgreSQL RLS.
- **DTOs**: `ApiDtos` groups Java `record` types with `of(entity)` factories. Entities are
  **never** serialised directly.
- **Catalog**: `CatalogProvider` is a CDI SPI (`name()`, `kind()`, `search()`,
  `upcoming()`). `CatalogService` indexes the providers by `Kind`, fans out and deduplicates
  by key (`dedupKey`). **Adding a provider means writing one `@ApplicationScoped implements
  CatalogProvider` class** — nothing else needs to change, and `BOOK` proves it: Open
  Library and the BnF are both registered for it, and neither the service, the resource nor
  the cache knows there are two. A provider that fails answers no result rather than
  raising, so the aggregate degrades to whatever the others found. The merge is
  round-robin, one rank at a time across the registered providers, rather than exhausting
  the first one before touching the next — with a shared `limit` a provider that simply
  answers with more results (or answers first) would otherwise fill the whole page and
  crowd the other one out, however good its answers were. A provider with fewer results,
  including none, just drops out of later rounds and the unused share goes to the others.
  A **search** is then re-ranked by relevance to the free-text query over the whole
  candidate pool — every provider's answers, not just the first `limit` the round-robin
  reached — before it is trimmed, so a genuine title match rises to the top whatever provider
  or rank it came in at; the round-robin order above survives only as the tie-break between
  equally-relevant entries. `upcoming` and `editionsOf` carry no query and keep the plain
  round-robin order. Entries fold on an **`aggregationKey`**: a result carrying a series and a
  volume — book catalogues parse both out of the title (`VolumeParser`), so every printing of
  "One Piece Tome 1" does, the BnF's ISBD "One Piece. 1, …" form included — keys on that series
  and volume, so every edition of it across providers collapses onto one slot, its fields
  combined by `mergeResults` (best cover, an ISBN, the largest page count) under a uniform
  "Series - Tome N" title. A volume-less result falls back to `dedupKey`, which folds both halves
  — accents stripped, case dropped, every run of punctuation or spacing reduced to one space — so
  "Astérix — Tome 1" and "Asterix, tome 1" key alike; it still carries the author, so two
  different books sharing a title are not merged, and this is why `BnfProvider` normalises its
  side too: it cuts the ISBD statement of responsibility off the title ("Dune / Frank Herbert ;
  traduit par…" → "Dune") and rewrites the authority heading ("Herbert, Frank (1920-1986). Auteur
  du texte") into the plain name Open Library returns, repeats dropped. Skip either and every
  French novel the two catalogues share is listed twice. The manga search also drops AniList's
  light-novel entries (`format_not_in: [NOVEL]`), which otherwise crowd a title search with
  prose editions of the same franchise. `Kind` grew past `BOOK`/`MANGA` to
  `COMIC`, `GRAPHIC_NOVEL` and `AUDIOBOOK` (V15/#178), then `POETRY` (V62/#818, filed by the
  reader, never by a provider), but only the first two have a provider
  registered: a title of a new medium is entered by hand and stored, and Discover simply
  finds nothing for it until a provider or the generic search (#189/#194) lands.
- **Catalog cache**: two levels behind `CatalogCache`, on the provider call rather than on
  the merged answer. Caffeine first (6 h for a search, 12 h for the releases), then the
  `catalog_cache` table (`CatalogCacheStore`), so a pod that has just started answers from
  PostgreSQL instead of re-spending the shared provider quotas. A miss takes an advisory
  lock on the key before calling out, so concurrent pods missing the same cold entry produce
  one outbound call, not one each. Hits and misses are counted per level
  (`librarius_catalog_cache_lookups_total{level,result}`) and a scheduled job drops the
  expired rows off the request path.
- **What a cold fetch costs the connection pool** — the trade-off settled by
  [#132](https://github.com/zelytra/Librarius/issues/132), because the shape of the code
  does not make it obvious. That advisory lock has to be held for the whole outbound call,
  otherwise it guarantees nothing; a PostgreSQL lock cannot outlive its transaction, nor a
  transaction its connection. **A cold fetch therefore holds one pooled connection while
  Open Library or AniList is on the line, and no rearrangement of the code avoids that** —
  only moving the claim into a leased row would, at the price of a migration, a poll loop and
  a way to tell a lease from a value, all to protect a deployment that runs one replica.
  The threshold, measured: **50 concurrent cold searches emptied the pool**, and the 51st
  request of any kind — library, wishlist, stats — waited the 5 s acquisition timeout and
  then failed. As a rate that is 50 / call duration: ~100 cold misses per second while the
  providers answer in 500 ms, but 4.5 per second at the 11 s worst case, which the
  30-per-minute quota reaches with nine users. `CatalogCacheConnectionTest` runs the same
  arithmetic against a pool of 4.
  What *is* bounded is how many cold fetches do it at once: `fetch.concurrency` permits
  (4 of the 50 the pool holds), taken **before** any connection is, so a fetch that has to
  queue queues on a worker thread. Forty-six connections therefore stay
  available to the rest of the API whatever the search rate. Past the permits — and past
  `fetch.queue-timeout` — a fetch goes out unlocked rather than queue for a connection, which
  costs one duplicated provider call instead of every other request in the pod;
  `librarius_catalog_cache_unlocked_fetches_total` counts those and is the signal to raise
  the permit count.
- **The pool has no metric**, which is worth knowing before the next person goes looking for
  one. `/q/metrics` carries JVM, Netty and worker-pool figures and nothing about the
  connection pool; `quarkus.datasource.jdbc.metrics.enabled=true` does not change that,
  because `quarkus-micrometer` ships no datasource binder, so the `agroal_*` gauges never
  reach Prometheus. Verified against the live endpoint, not assumed. Until it is wired up,
  pool exhaustion is only visible once it has become 5xx, through
  `LibrariusApiHighErrorRate` — whose runbook already names it as a cause. The leading
  indicator would be `agroal_awaiting_count`, and an alert on it is worth adding the day the
  gauge exists; adding the rule first would only produce silence that reads as calm.
- **Outbound deadline**: `quarkus.rest-client.*.read-timeout` is not the ceiling it looks
  like — Vert.x restarts that timer on every chunk received, so it bounds silence, not
  slowness. `librarius.catalog.provider.call-timeout` (12 s) is the absolute one, applied by
  the providers on the `Uni` the REST clients return. That is why those clients are reactive:
  a synchronous call cannot be given up on.
- **Import**: the same SPI pattern through `LibraryImporter`, exposed by
  `POST /api/import/{source}` and `POST /api/import/csv`.
- **Migrations**: Flyway on startup, Hibernate in `validate`. The schema is the truth; an
  entity that does not match makes startup fail — that is the intended behaviour.
- **Tests**: `@QuarkusTest` with **Dev Services** (ephemeral PostgreSQL + Keycloak, users
  `alice`/`bob`). No external service is needed to run `mvnw verify`.

### Decided changes

1. **A `series` table** plus `work.series_id`, with a migration from `work.series_title`.
2. ~~**SQL aggregations** for the statistics~~ — done ([#40](https://github.com/zelytra/Librarius/issues/40)).
3. **Pagination** (`page`, `size`) on `GET /api/library` and `GET /api/wishlist`.
4. **Rate limiting** on `/api/catalog/*` (per user).
5. ~~**A persistent `catalog_cache`** alongside Caffeine~~ — done
   ([#65](https://github.com/zelytra/Librarius/issues/65)).
6. ~~Removal of `HelloResource`~~ — done ([#41](https://github.com/zelytra/Librarius/issues/41)).

## 4. Native shell — `apps/mobile`

```text
apps/mobile/
  capacitor.config.ts   # appId, appName, webDir → ../web/dist
  package.json          # Capacitor 7, plus "@librarius/web": "workspace:*"
  tsconfig.json
  android/               # native project, committed — see MOBILE.md § 7
```

Bootstrapped by [#67](https://github.com/zelytra/Librarius/issues/67). The workspace holds
**no application code**: the native WebView loads the bundle `apps/web` produces, so every
screen is written once. `webDir` reaches that build output directly, and the workspace
dependency is what orders the build — `pnpm mobile:build` runs `@librarius/web build`, then
`cap sync`.

`apps/mobile/android` now exists and is committed — generated by `cap add`, built in CI on
`ubuntu-latest` (which carries the Android SDK) without a signed release yet
([#70](https://github.com/zelytra/Librarius/issues/70), see [MOBILE](MOBILE.md) § 7 for what
is and is not tracked in git). `apps/mobile/ios` still does not exist
([#71](https://github.com/zelytra/Librarius/issues/71)). Capacitor is pinned to 7.x because
its 8.x CLI required Node 22 while the repository still built on Node 20 — **that reason is
gone**: `.nvmrc` moved to 24 with the toolchain upgrade
([#133](https://github.com/zelytra/Librarius/issues/133)). The pin is now simply untested,
not blocked. See [MOBILE](MOBILE.md) § 4.

**Two things do not work inside the container yet**, and neither can be finished before a
native project exists:

- **Sign-in.** The native origin (`https://localhost` on Android, `capacitor://localhost`
  on iOS) is not a redirect target, RFC 8252 rules out signing in inside the WebView, and
  the callback comes back through a custom scheme. `redirect_uri` is already branched to
  `fr.zelytra.pagivore://auth`; the Keycloak client, the two plugins, the custom
  `INavigator` and the natively registered scheme are still missing.
- **The API base URL.** The generated client calls relative URLs, which resolve against the
  bundle once it is served from the container, and the API's CORS origins know nothing of
  the native ones.

Both are written out in full in [MOBILE](MOBILE.md).

## 5. Front ↔ back contract

```text
apps/api (JAX-RS annotations)
   └─ mvnw package → openapi/openapi.{json,yaml}   (generated at build time)
        └─ pnpm gen:api (orval) → apps/web/src/api/generated/librarius.ts
```

The **`openapi-sync`** workflow regenerates and fails on any diff: the schema and the client
are therefore **always** committed up to date. Any PR touching the API must include the
regeneration.

## 6. Security

| Aspect | State |
|---|---|
| Authentication | Keycloak OIDC, `quarkus.oidc.application-type=service`, JWT validated against JWKS |
| Authorisation | `@Authenticated` on every resource, except the covers under `/api/covers` — the BnF proxy and members' uploads (`@PermitAll`, an `<img>` sends no token) and `/api/agent/feedback` (`@PermitAll` behind the `X-Api-Key` of `LIBRARIUS_AGENT_API_KEY`, closed while unset, #518) |
| Data isolation | Application-level, through `user_id` in every query — locked down by `DataIsolationTest` since [#39](https://github.com/zelytra/Librarius/issues/39) |
| Secrets | ⚠️ In plaintext in `infra/helm/librarius/values.yaml` — to be moved to Kubernetes Secrets |
| Exposed surface | Only `/auth/realms/librarius`, `/auth/resources`, `/api` and `/` are routed — not the Keycloak console nor the master realm (#577). Swagger UI is dev/test only, `/q` is cluster-internal ([#62](https://github.com/zelytra/Librarius/issues/62)) |
| Browser hardening | `apps/web/security-headers.conf` (#580): CSP `script-src 'self' 'wasm-unsafe-eval'`, no inline script (the theme boot is `public/theme-boot.js`), `frame-ancestors 'none'`, HSTS, nosniff, referrer and permissions policies |
| SEO (#739–#742) | Public pages listed in `src/publicPages.ts`, pre-rendered by `scripts/prerender.mjs` and hydrated by `main.tsx`; `usePageMeta` writes title, description, robots, canonical (always `https://pagivore.fr`), Open Graph, JSON-LD; `public/robots.txt` + generated `sitemap.xml`; `web.indexable` keeps staging out of the index. Wiki: Architecture § Search engines |
| Realm | Password grant off for `librarius-web` (#578), lockout after 10 failures and a 10-character policy (#579), rotated refresh tokens (#581), login and admin events kept 30 days (#584). Verified addresses and the password reset turn on with the `librarius-keycloak-smtp` Secret (#589) |
| Cluster | Pods without privileges or service-account token, network policies denying by default (#582), checked by `chart.yml` |
| Rate limiting | Per caller: the catalog per minute and per day (`catalog.RateLimiter`); imports, exports, reports and covers sent per hour (`security.ActionQuota`, #583). The anonymous covers have none yet (#588) |
| Static analysis | CodeQL on `javascript-typescript` and `java-kotlin`, weekly and on every pull request (`codeql.yml`) |
| Dependency vulnerabilities | `pnpm audit --prod --audit-level high` blocks the pull request (`audit.yml`); Maven is covered by Dependabot alerts only — no keyless CI gate exists (see below) |
| Supply chain | Every GitHub Action pinned by commit SHA, version in a trailing comment; Dependabot bumps SHA and comment together |
| Dependency updates | Dependabot, condensed (#133), monthly, npm weekly (#892): per ecosystem one group of minor/patch bumps (npm: Capacitor, runtime and toolchain apart), one of majors, one of security fixes (`applies-to: security-updates`), 3 open PRs at most, 4 for npm. Transitive npm advisories: see below |

The Maven side has no CI gate: OWASP dependency-check now needs an NVD API key, and the
keyless alternatives (Sonatype OSS Index anonymous, GitHub's dependency-review) either
throttle per runner IP or need the dependency graph enabled on the repository. Enabling
**Dependency graph** and **Dependabot security updates** in the repository settings is the
missing piece; the gate can then be revisited.

### What Dependabot updates by itself (#884, #892)

| Vulnerable npm package | What brings the fix |
|---|---|
| direct | its security pull request |
| indirect, a fixed version is in the parent's range | its security pull request, **which needs pnpm 11.23 or later**: with an older pnpm it asks for the latest version, gets nothing and ends on `security_update_not_possible` |
| indirect, only a newer parent accepts the fix | the weekly version updates, which raise the parent; the security run still ends on `security_update_not_possible` |
| indirect, the parent has no release that accepts the fix | a person: an override |

Version updates wait until a release is three days old (Dependabot's default); security updates
do not. pnpm 11 refuses to install a release younger than a day, so a security pull request
opened within hours of the fix is red with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`: re-run its
checks the next day.

By hand, `pnpm audit` lists what is open on the whole tree and `pnpm why -r <package>` names
the parent. Then, in this order:

1. **Raise the parent** when it has a release that accepts the fix. The four
   `@capacitor/{core,cli,android,ios}` move together, `core` in `apps/web` too, and
   `pnpm mobile:build` rewrites the version in `CapApp-SPM/Package.swift`: commit it.
2. **Refresh the lockfile** when the parent's range already allows a fixed version. To move that
   package alone, add an override for it, run `pnpm install --lockfile-only`, remove the
   override and run it again: pnpm keeps what is locked. `pnpm update -r <package>` works too,
   and moves unrelated indirect dependencies along.
3. **Add an override** when the parent has no such release: `overrides` in
   `pnpm-workspace.yaml`, scoped to that parent, once the tool has been run with it. In place:
   `glob` under `workbox-build`, `node-html-parser` under `@capacitor/assets`, `minimatch` 7–11,
   `brace-expansion` 1.x.

### Where the session lives (#581)

The OIDC user — access token and the `offline_access` refresh token — stays in `localStorage`
(`auth/oidc.ts`): a backend-for-frontend holding it in an `HttpOnly` cookie would mean a
server-side session layer this stack does not have, and the native shell needs the same
token in its own storage anyway. The blast radius is reduced instead: a strict CSP is the
first defence against the script that would read it (#580), and refresh tokens rotate
(`revokeRefreshToken`) and work twice at most (`refreshTokenMaxReuse` 1): a stolen one stops
working once the reader's app and the thief have both used it. Strictly single-use would sign
a reader out whenever two tabs refresh in the same instant, which the shared `localStorage`
store makes ordinary. Revisit with a BFF if a stolen session ever shows up.

## 7. Deployment

The `infra/helm/librarius` chart: `web`, `api`, `postgres` (`local-path` PVC, two databases
`librarius` + `keycloak`), `keycloak`, `ingress` (Traefik + cert-manager).
Push to `main` → `cd.yml` → build/push GHCR images tagged `<sha>` → `helm upgrade`.

Both deployments roll (`maxSurge: 1`, `maxUnavailable: 0`): the replacement pod must be
ready before the running one stops. The node fits the surge because the CPU **requests**
were cut to what the pods measurably use — it was never short of CPU, only of unclaimed
requests. `api.strategy=Recreate` remains available for a migration that is not backward
compatible, since a surging API migrates while the previous one still serves.
docs/DEPLOYMENT.md § "Deploying without downtime".

The OIDC authority is **baked into the web image at build time**
(`--build-arg VITE_OIDC_AUTHORITY`): changing domain requires a rebuild.

## 8. Architecture decisions

| # | Decision | Rationale | Status |
|---|---|---|---|
| 1 | Shared catalog / private ownership | Avoids duplication, enables global stats | ✅ Applied |
| 2 | Keycloak rather than home-grown auth | Do not reimplement register/reset/refresh | ✅ Applied |
| 3 | Flyway owns the schema | Versioned migrations, no Hibernate drift | ✅ Applied |
| 4 | Generated TS client (orval) + CI gate | Front/back contract always in sync | ✅ Applied |
| 5 | Rank as a column, not a join table | A title carries at most one rank | ✅ Applied (a simplification vs the initial vision) |
| 6 | Provider release dates, not French ones, on the generic catalog trends | No reliable free API for French publishers | ✅ Accepted for `/api/catalog/upcoming`. Partially revisited by `upcoming_release` ([#57](https://github.com/zelytra/Librarius/issues/57)): a curated or catalog-derived French date now travels alongside the provider one, labelled by market — still hand-entered, no automated French-publisher feed |
| 7 | React Query for server state, behind a fetch-based orval mutator | Removes hand-rolled cache/retry/invalidation, and attaches the token in one place. Fetch rather than axios: the react-query client defaults to axios, which would add a dependency for nothing. Since orval 8 the mutator takes `(url, RequestInit)` and the generated code builds the URL and encodes the body, so `apiClient.ts` is down to the session concerns | ✅ Applied |
| 8 | CSS Modules + tokens, no more inline | Dark mode, consistency, reuse | ✅ Applied |
| 9 | Capacitor for the native mobile app | ISBN scanning + push notifications, shared code | 🚧 Bootstrapped ([#67](https://github.com/zelytra/Librarius/issues/67)): the shell loads the web bundle; native projects and native sign-in pending |
| 10 | End-to-end suite against the real images, with the external catalogs stubbed | The regressions that reached staging were integration ones (the service worker swallowing the OIDC redirect, a misrouted ingress); only a browser talking to the real stack sees them. Open Library, the BnF and AniList are stubbed because every provider swallows its own failures: an unavailable third party would look like an empty result set. **Every catalog must be stubbed, not just the ones a journey is about** — the two book providers share one result limit, so a catalogue left pointing at the real internet answers a full page of its own editions and pushes the fixtures out of the response | ✅ Applied |
| 11 | Account deletion goes through Keycloak **first**, and refuses outright when it cannot | The two halves of an account live in two systems that fail independently. Erasing the rows while the login survives gives the user a freshly provisioned empty account on their next sign-in — indistinguishable from data loss, and irreversible. The reverse window (login gone, rows orphaned) is far less likely and is recoverable by hand from the deletion log | ✅ Applied |
| 12 | The Keycloak admin call is two plain HTTP requests, not the admin-client extension | Token then `DELETE /admin/realms/{realm}/users/{id}`: about sixty lines against a JAX-RS client stack and a build-time configuration nothing else here needs. It also keeps the degradation path — "not configured" as a first-class outcome — under our control rather than the extension's | ✅ Applied |
