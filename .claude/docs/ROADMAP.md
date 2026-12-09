# Roadmap — Librarius

Target: a **public**, multi-user product, delivered as a **PWA**. A native mobile application
is kept possible but will not be published ([#793](https://github.com/zelytra/Librarius/issues/793)).
Ten milestones, from the most structural to the most exposed. Each milestone is a **GitHub
milestone**; the issues carry the detail and the acceptance criteria.

> Live tracking: https://github.com/zelytra/Librarius/milestones
>
> **GitHub is the source of truth.** This file exists to give the ordering and the
> dependencies a milestone list cannot express; where the two disagree, the milestone wins
> and this file is wrong.

## Ordering principle

1. **v0.3 first**: without shared server state or a design system, every new feature
   multiplies the debt. Clean up before widening the scope. **Closed.**
2. **v0.4 next**: the `series` table gates the Series screen, the Series view in the
   Collection, missing volumes and personalised releases. It is the deepest dependency in
   the product. **Three issues left.**
3. **v0.5 can run in parallel**: the operational topics do not touch application code and
   can move independently.
4. **v0.6** depends on v0.3 (a clean API client) but not on v0.4.
5. **v0.7** turns the reading loop into a workflow: a fourth status, the screens a finished
   or abandoned title leads to, and the to-read pile on Home.
6. **v0.8** widens the catalog itself — authors as entities, editions enriched from the
   providers, a search that stops demanding a single medium, and media beyond books and
   manga. The deepest of the later milestones.
7. **v0.9** is the interface one: a real desktop layout, onboarding, a branded auth gate.
   It touches every screen, so it comes after the screens stop changing shape.
8. **v1.0** closes out what a public product requires.
9. **v1.1** builds the trust machinery — a trusted flag, reporting, contribution — which
   v1.2 needs before anything is shared between accounts.
10. **v1.2** opens the product to other people: follows, shared reviews, a feed. Last,
    because everything before it is what there would be to share.

## Where to start

An agent picking the project up with no more precise instruction takes, in this order:

1. **[#58](https://github.com/zelytra/Librarius/issues/58)** — the chart no longer carries
   any credential, but the exposed passwords are still valid: **rotating them on the
   cluster** is a manual step, procedure in `docs/DEPLOYMENT.md`. Nothing an agent can do
   alone, and nothing else in this list matters as much.
2. **[#60](https://github.com/zelytra/Librarius/issues/60)** — ✅ closed: alerting is wanted
   on production only (#727), and the `uptime` probe of pagivore.fr is it. Staging runs no
   Prometheus/Alertmanager and is not probed.
3. **[#59](https://github.com/zelytra/Librarius/issues/59)** — the backup CronJob is
   shipped but off, and no restore has ever been run against the cluster.
4. **[#187](https://github.com/zelytra/Librarius/issues/187)** — the chart can autoscale
   now, and the node cannot: 3805m of its 4000m of CPU requests are committed, ~3500m of
   them by other stacks. **Freeing capacity, adding a node or taking a bigger one** is a
   decision only the maintainer can make, and until it is made `autoscaling.enabled` stays
   off. `docs/DEPLOYMENT.md` § "Scaling out".

Already handled: [#36](https://github.com/zelytra/Librarius/issues/36) (front-end coverage)
and [#39](https://github.com/zelytra/Librarius/issues/39) (data isolation), which now acts as
a safety net for the rest of the work, plus
[#32](https://github.com/zelytra/Librarius/issues/32) and
[#34](https://github.com/zelytra/Librarius/issues/34) (CSS Modules and the shared palette),
and [#42](https://github.com/zelytra/Librarius/issues/42) (the dark theme and the System
preference).

---

## v0.3 — Foundations & quality

**Goal**: make the code extensible. No new user-visible feature, but every later one depends
on it.

**Exit criterion**: no hand-rolled loading `useEffect` left, no durable inline presentation
styling left, front-end coverage on the 7 screens, data isolation covered by tests.

| Issue | Topic | Depends on |
|---|---|---|
| [#30](https://github.com/zelytra/Librarius/issues/30) | ✅ Move server state to TanStack Query | — |
| [#31](https://github.com/zelytra/Librarius/issues/31) | ✅ Orval mutator: token injection and refresh | #30 |
| [#32](https://github.com/zelytra/Librarius/issues/32) | ✅ Extract inline styles into CSS Modules | — |
| [#33](https://github.com/zelytra/Librarius/issues/33) | ✅ Shared loading, error and empty states | #30 |
| [#34](https://github.com/zelytra/Librarius/issues/34) | ✅ Factor out the cover palette and delete mockData.ts | #32 |
| [#35](https://github.com/zelytra/Librarius/issues/35) | ✅ Extract every hardcoded string into i18n | — |
| [#36](https://github.com/zelytra/Librarius/issues/36) | ✅ Cover the seven screens with Vitest | — |
| [#37](https://github.com/zelytra/Librarius/issues/37) | ✅ Playwright end-to-end suite on the critical journeys | #36 |
| [#38](https://github.com/zelytra/Librarius/issues/38) | ✅ Server-side pagination and filtering for library and wishlist | — |
| [#39](https://github.com/zelytra/Librarius/issues/39) | ✅ Per-user data isolation tests | — |
| [#40](https://github.com/zelytra/Librarius/issues/40) | ✅ Compute statistics in SQL | — |
| [#41](https://github.com/zelytra/Librarius/issues/41) | ✅ Remove HelloResource | — |
| [#42](https://github.com/zelytra/Librarius/issues/42) | ✅ Real dark theme driven by tokens | #32 |

---

## v0.4 — Core product

**Goal**: deliver the functional depth that sets Librarius apart — series, volumes, reading
progress, editions.

**Exit criterion**: a manga reader can see their series, their missing volumes, follow a
series and get its releases; a novel reader can track their progress page by page and their
annual goal.

| Issue | Topic | Depends on |
|---|---|---|
| [#43](https://github.com/zelytra/Librarius/issues/43) | ✅ V4 migration: series and series_follow tables | — |
| [#44](https://github.com/zelytra/Librarius/issues/44) | ✅ /api/series API: details, volumes and follow | #43 |
| [#45](https://github.com/zelytra/Librarius/issues/45) | ✅ Series screen: volume grid | #44 |
| [#46](https://github.com/zelytra/Librarius/issues/46) | ✅ "Series" view in the Collection | #44 |
| [#47](https://github.com/zelytra/Librarius/issues/47) | ✅ Reading progress input in the Detail screen | — |
| [#48](https://github.com/zelytra/Librarius/issues/48) | ✅ Personal rating and private review (V7 migration) | — |
| [#49](https://github.com/zelytra/Librarius/issues/49) | ✅ Alternate editions of a work in the Detail screen — enriching them from the providers left open | — |
| [#50](https://github.com/zelytra/Librarius/issues/50) | ✅ Annual reading goal: setting and gauge on the Home screen | — |
| [#51](https://github.com/zelytra/Librarius/issues/51) | ✅ Custom category management (V9 migration) — assigning one from the Detail screen still pending | — |
| [#52](https://github.com/zelytra/Librarius/issues/52) | ✅ Richer wishlist: editing, budget and conversion | — |
| [#114](https://github.com/zelytra/Librarius/issues/114) | ✅ Order the wishlist by urgency and not by the enum name | — |
| [#53](https://github.com/zelytra/Librarius/issues/53) | ✅ Advanced search and manual add in Discover | — |
| [#54](https://github.com/zelytra/Librarius/issues/54) | ✅ Customizable Home screen: reorder and hide sections | — |
| [#55](https://github.com/zelytra/Librarius/issues/55) | ✅ Time-based statistics and reading pace | #40 |
| [#56](https://github.com/zelytra/Librarius/issues/56) | ✅ V6 migration: normalized genres — API, genre filter pending in the Collection screen | — |
| [#57](https://github.com/zelytra/Librarius/issues/57) | ✅ Personalized upcoming releases and upcoming_release table (V8 migration) | #43, #44 |

---

## v0.5 — Operations & security

**Goal**: be able to run the service without risking data loss or a silent outage. Can move
in parallel with v0.4.

**Exit criterion**: no secret in the repository, a restore procedure actually tested, an
alert received when something breaks, deployment without downtime.

| Issue | Topic | Depends on |
|---|---|---|
| [#85](https://github.com/zelytra/Librarius/issues/85) | ✅ CD deployment fails: Kubernetes credentials rejected — settled by the move to the `librarius` namespace, eight green deployments since | — |
| [#58](https://github.com/zelytra/Librarius/issues/58) | 🔴 Move secrets out of values.yaml into Kubernetes Secrets — chart done, rotation pending on the cluster | — |
| [#59](https://github.com/zelytra/Librarius/issues/59) | 🔴 Automated PostgreSQL backups with a tested restore procedure — CronJob and procedure shipped (off by default), the restore itself is still to be exercised on the cluster | — |
| [#60](https://github.com/zelytra/Librarius/issues/60) | ✅ Alerting — production only (#727): the `uptime` workflow opens an issue when pagivore.fr stops answering; the chart's Prometheus + Alertmanager ship off | — |
| [#61](https://github.com/zelytra/Librarius/issues/61) | ✅ Rate limiting on catalog endpoints | — |
| [#62](https://github.com/zelytra/Librarius/issues/62) | ✅ Restrict Swagger UI and /q endpoints in production | — |
| [#63](https://github.com/zelytra/Librarius/issues/63) | Semantic versioning of images and a rollback procedure — pipeline and documentation done, the rollback itself is still to be exercised on the cluster | — |
| [#64](https://github.com/zelytra/Librarius/issues/64) | ✅ Zero-downtime deployment — exercised on the cluster, 21 s rollout, 124 probes without a single failure | — |
| [#136](https://github.com/zelytra/Librarius/issues/136) | ✅ Image pull no longer depends on a credential: the GHCR packages are public, the chart carries no pull secret, and `cd.yml` checks the anonymous pull before deploying | #64 |
| [#65](https://github.com/zelytra/Librarius/issues/65) | ✅ Persistent catalog cache | — |
| [#66](https://github.com/zelytra/Librarius/issues/66) | ✅ Harden CI: dependencies and static analysis | — |
| [#133](https://github.com/zelytra/Librarius/issues/133) | Stage the web toolchain upgrade, and clear the advisories it blocks — both blockers are upstream, see [INVENTORY](INVENTORY.md) debt #20 | — |
| [#187](https://github.com/zelytra/Librarius/issues/187) | 🔴 Size and autoscale api and web — target recorded, HPA and PostgreSQL connection budget shipped, k6 load test written. The HPA ships **off**: the node has 195m of CPU requests left, enough for a second `api` pod but not for a release on top of one. Freeing that capacity is a cluster-sizing decision, and nothing here has been run against the cluster | #64 |

---

## v0.6 — Native mobile app (Capacitor)

> **Parked** ([#793](https://github.com/zelytra/Librarius/issues/793)): no store release is planned, the PWA is the only supported client. What
> shipped below stays maintained so the option remains open; #71 and #185 were closed as not
> planned.

**Goal**: barcode scanning in a bookshop, the product's number-one offline use case, plus
push notifications.

**Exit criterion**: an installable Android APK produced by CI, working ISBN scanning, a
release notification actually received.

| Issue | Topic | Depends on |
|---|---|---|
| [#67](https://github.com/zelytra/Librarius/issues/67) | ✅ Capacitor bootstrap: apps/mobile application — shell over the web bundle; native sign-in still blocked, see [MOBILE](MOBILE.md) | #30, #31 |
| [#68](https://github.com/zelytra/Librarius/issues/68) | ISBN barcode scanning | #67, #53 |
| [#69](https://github.com/zelytra/Librarius/issues/69) | Push notifications: releases and wishlist | #57, #67 |
| [#70](https://github.com/zelytra/Librarius/issues/70) | ✅ Android build pipeline: a tag builds the signed app bundle Play takes and a signed APK to sideload; publishing documented in `docs/wiki/Mobile-Android-Play-Store.md`. Creating the keystore and the Play account stays with the owner, see [MOBILE](MOBILE.md) § 8 | #67 |
| [#524](https://github.com/zelytra/Librarius/issues/524) | ✅ Capacitor 8 and API 36, which Play requires of every new app and every update | #70 |
| [#525](https://github.com/zelytra/Librarius/issues/525) | ✅ The signed `.aab` Play takes, beside the APK | #70 |
| [#526](https://github.com/zelytra/Librarius/issues/526) | ✅ Librarius' own launcher icon, splash screen and store artwork | #70 |
| [#527](https://github.com/zelytra/Librarius/issues/527) | ✅ The installed app talks to the deployed API instead of its own assets | #67 |
| [#528](https://github.com/zelytra/Librarius/issues/528) | ✅ Sign-in in the system browser, callback on the app's own scheme — the open point of the bootstrap. Device run still owed | #67 |
| [#529](https://github.com/zelytra/Librarius/issues/529) | ✅ Safe areas: nothing drawn under the status bar or the gesture bar | #524 |
| [#530](https://github.com/zelytra/Librarius/issues/530) | ✅ Play Console procedure: account, listing, data safety, first upload | #70 |
| [#531](https://github.com/zelytra/Librarius/issues/531) | ✅ iOS built, signed and uploaded to TestFlight from CI, with no Mac anywhere | #70 |
| [#533](https://github.com/zelytra/Librarius/issues/533) | ✅ Status bar icons follow the chosen palette, not the device's dark mode | #529 |
| [#71](https://github.com/zelytra/Librarius/issues/71) | ⏸️ Not planned (#793) — iOS build and publishing procedure — what is left of it is the device checks: sign-in, scanning, safe areas on a real iPhone | #531 |
| [#185](https://github.com/zelytra/Librarius/issues/185) | ⏸️ Not planned (#793) — Over-the-air updates for the mobile app's web bundle — ship a web fix without a store review | #67, #70 |

---

## v0.7 — Reading workflow & book states

**Goal**: make the reading loop a workflow rather than three buttons. Finishing a book
should lead somewhere, giving up on one should be sayable, and what is waiting should be
visible.

**Exit criterion**: a title can be abandoned and says so; finishing or abandoning one opens
the same rating-and-shelving screen; the to-read pile is on Home; a scan in a bookshop adds
a volume without a confirmation per item.

| Issue | Topic | Depends on |
|---|---|---|
| [#163](https://github.com/zelytra/Librarius/issues/163) | ✅ Track abandoned titles as a fourth reading status (V11 migration) — `ABANDONED` keeps the reading position and is excluded from everything counted as "finished" | — |
| [#164](https://github.com/zelytra/Librarius/issues/164) | Show a rating and shelving screen when a title is finished | #48 |
| [#165](https://github.com/zelytra/Librarius/issues/165) | Offer the same rating and shelving screen when a title is abandoned | #163, #164 |
| [#166](https://github.com/zelytra/Librarius/issues/166) | Surface the to-read pile on the Home screen | — |
| [#168](https://github.com/zelytra/Librarius/issues/168) | Barcode scanning: pick a target state and skip per-item confirmation | #68 |
| [#193](https://github.com/zelytra/Librarius/issues/193) | Babelio import is offered by handle in Settings, but always fails | — |

---

## v0.8 — Universal search, authors & editions

**Goal**: widen the catalog itself. Authors become entities rather than a string on a work,
editions get enriched from the providers, and search stops assuming a single medium.

**Exit criterion**: one search feed across every medium; an author has a page with their
bibliography and can be followed; a work's editions carry covers the providers know about.

| Issue | Topic | Depends on |
|---|---|---|
| [#184](https://github.com/zelytra/Librarius/issues/184) | ✅ Catalog entries stop losing their provider reference on add — the prerequisite for enriching anything (V12). Nothing is backfilled: only entries added from Discover after it carry a reference, and Open Library returns none to store until its provider is taught to ask for the work key | — |
| [#178](https://github.com/zelytra/Librarius/issues/178) | ✅ Grow the medium taxonomy beyond books and manga: `Kind` gains `COMIC`, `GRAPHIC_NOVEL` and `AUDIOBOOK` next to `BOOK`/`MANGA`, documented on the live columns by V15. Additive — the `kind` column already accepted them, existing rows are untouched, and the binary Books/Manga toggle stays as it is until a follow-up (#189/#194/#183) reworks it | — |
| [#189](https://github.com/zelytra/Librarius/issues/189) | ✅ Catalog search stops requiring a single mandatory kind — `GET /api/catalog/search` takes a repeatable `kind` with no default; the unified feed in Discover is #194 | #178 |
| [#194](https://github.com/zelytra/Librarius/issues/194) | ✅ Discover: one result feed across every medium — the Book/Manga toggle is gone, each result carries its own medium badge, and the advanced panel gained a multi-select medium filter | #189 |
| [#179](https://github.com/zelytra/Librarius/issues/179) | ✅ A second book catalog provider — the **BnF** over SRU, not Google Books, which the user ruled out in [#9](https://github.com/zelytra/Librarius/pull/9) | — |
| [#239](https://github.com/zelytra/Librarius/issues/239) | ✅ `CatalogService` merges the two book providers round-robin instead of first-come-first-served, so the faster/more verbose one can no longer fill the whole page alone | #179 |
| [#197](https://github.com/zelytra/Librarius/issues/197) | ✅ Enrich a work's editions and their covers from its provider: `GET /api/works/{id}/editions` merges the provider's other printings next to the stored ones, cached and rate-limited, best-effort. Wired and tested against a stubbed provider but dormant in practice — no shipped provider feeds it yet (Open Library stores no usable work key), see [API](API.md) gap A12 | #49, #184 |
| [#182](https://github.com/zelytra/Librarius/issues/182) | ✅ Author catalog entities: `author`, `work_author` and `author_follow` (V13), backfilled from the free-text credit lines. Spellings that fold alike are one person and nothing more is claimed — no alias table, no initial expansion, no namesake disambiguation | — |
| [#196](https://github.com/zelytra/Librarius/issues/196) | ✅ Author API: bibliography, search and follow — `/api/authors` search, detail with bibliography, and follow/unfollow; enriching the bibliography from a provider is left to a later issue (gap A13) | #182 |
| [#199](https://github.com/zelytra/Librarius/issues/199) | ✅ Author page: portrait, bibliography and follow — `/authors/:id`, plus name resolution on the Detail screen's credit line and a minimal author search in Discover | #196 |

---

## v0.9 — Desktop, onboarding & interface foundations

**Goal**: the application is a phone screen stretched wide. This milestone gives it a real
desktop layout and the interface pieces every screen leans on.

**Exit criterion**: a wide viewport gets a side nav and a grid rather than a centred column;
signing in shows something branded; loading and empty states stop flashing.

| Issue | Topic | Depends on |
|---|---|---|
| [#169](https://github.com/zelytra/Librarius/issues/169) | ✅ Loading indicator: compact and large formats, with an appearance delay | #33 |
| [#170](https://github.com/zelytra/Librarius/issues/170) | ✅ Authentication gate: a branded waiting screen instead of plain text | #169 |
| [#171](https://github.com/zelytra/Librarius/issues/171) | ✅ Desktop layout foundation: breakpoints and a real grid | — |
| [#172](https://github.com/zelytra/Librarius/issues/172) | ✅ Desktop navigation: a side nav for wide viewports | #171 |
| [#173](https://github.com/zelytra/Librarius/issues/173) | ✅ Desktop layout: Home and Collection | #171, #172 |
| [#174](https://github.com/zelytra/Librarius/issues/174) | ✅ Desktop layout: Discover, Wishlist and Stats | #171, #172 |
| [#175](https://github.com/zelytra/Librarius/issues/175) | ✅ Desktop layout: Detail, Series and Settings | #171, #172 |
| [#181](https://github.com/zelytra/Librarius/issues/181) | ✅ Home screen: a book stack visualizing total books and pages read | — |
| [#183](https://github.com/zelytra/Librarius/issues/183) | ✅ Library screen: separate shelves by support type | #178 |
| [#176](https://github.com/zelytra/Librarius/issues/176) | A Keycloak login theme matching the application | — |
| [#177](https://github.com/zelytra/Librarius/issues/177) | ✅ Social sign-in with Google and Apple — e-mail only ([#538](https://github.com/zelytra/Librarius/issues/538)); live once the owner creates the two Secrets (`docs/DEPLOYMENT.md`) | #176 |

---

## v1.0 — Public product

**Goal**: what a public release demands — compliance, onboarding, languages, accessibility,
performance.

**Exit criterion**: a stranger can create an account, understand the app, export or delete
their data, in French or in English, with a Lighthouse score ≥ 90.

> This is the milestone that opens a **production** environment. `librarius.zelytra.fr`
> remains staging until then. The v0.5 items tolerated in staging — secrets, backups,
> downtime on deployment — become blocking here.

| Issue | Topic | Depends on |
|---|---|---|
| ✅ [#72](https://github.com/zelytra/Librarius/issues/72) | Library export (CSV and JSON) | — |
| [#73](https://github.com/zelytra/Librarius/issues/73) | 🔴 Account deletion and erasure of all user data — API, cascade and UI shipped; the Keycloak side is only exercised against a CDI stand-in, never a live Keycloak. Stays open until the service account is created on the cluster and a real deletion has been exercised, see `docs/DEPLOYMENT.md` § "Account deletion" | — |
| [#74](https://github.com/zelytra/Librarius/issues/74) | ✅ Terms of service, privacy policy and legal notice | #72, #73 |
| ✅ [#75](https://github.com/zelytra/Librarius/issues/75) | User profile: display name, language, time zone — `PATCH /api/me` and a Settings profile section; the language persists to the account and follows it across devices | — |
| ✅ [#76](https://github.com/zelytra/Librarius/issues/76) | First-login onboarding — a short, dismissible tour on Home for a new empty account (import, discover, annual goal), never shown to a returning user, replayable from Settings | — |
| ✅ [#77](https://github.com/zelytra/Librarius/issues/77) | Complete English locale | #35 |
| [#78](https://github.com/zelytra/Librarius/issues/78) | Accessibility: WCAG 2.1 level AA — **done** (axe-core audit green on every screen and theme; NVDA/VoiceOver pass still to run) | #32, #42 |
| [#79](https://github.com/zelytra/Librarius/issues/79) | ✅ Performance: bundle budget and Lighthouse — first payload shrunk and locked down in CI | — |
| [#80](https://github.com/zelytra/Librarius/issues/80) | Public landing page | — |
| ✅ [#81](https://github.com/zelytra/Librarius/issues/81) | User documentation — `docs/GUIDE.md` and a sample CSV, in French, linked from the README. The link **from inside the app** is a code change and rides with #80 | — |
| [#103](https://github.com/zelytra/Librarius/issues/103) | Provision the production environment on librarius.fr — the milestone's own exit condition, and a domain nobody has bought | #58, #59, #63 |

---

## v1.1 — Trust & contributions

**Goal**: let members improve the shared catalog without letting anyone vandalise it. The
trust machinery has to exist before v1.2 shares anything between accounts.

**Exit criterion**: a member can report a catalog error and contribute a missing cover; a
trust flag is computed, shown, and revoked automatically when reports are upheld.

| Issue | Topic | Depends on |
|---|---|---|
| [#180](https://github.com/zelytra/Librarius/issues/180) | ✅ Trust flag: automatic evaluation and storage on app_user — a daily job grants `app_user.trusted` from tenure, read count and a clean report record (V16); nothing revokes it yet, that is #195 | — |
| [#186](https://github.com/zelytra/Librarius/issues/186) | ✅ Trusted badge next to a member's display name — `trusted` on `MeDto`/`MemberSummaryDto`, shown next to the display name in Settings | #180 |
| [#192](https://github.com/zelytra/Librarius/issues/192) | ✅ Report button: flag catalog errors — `POST /api/reports`, write-only, plus a report affordance on the Detail and Series screens; feeding automatic revocation is #195 | — |
| [#195](https://github.com/zelytra/Librarius/issues/195) | Automatic trust revocation from upheld reports | #180, #192 |
| [#198](https://github.com/zelytra/Librarius/issues/198) | Trusted contribution: missing covers and unlisted catalog entries | #180, #197 |
| [#618](https://github.com/zelytra/Librarius/issues/618) | ✅ Member edit proposals on an edition (with its work) or a series, reviewed in the admin Catalogue tab, authors notified (V50) | — |
| [#619](https://github.com/zelytra/Librarius/issues/619) | ✅ Sale links on an edition, closed list of stores by host | #618 |
| [#620](https://github.com/zelytra/Librarius/issues/620) | ✅ Automatic check of a proposal against the store page it links to (ISBN + title), applied at once when it passes | #619 |
| [#621](https://github.com/zelytra/Librarius/issues/621) | ✅ Admins list and uphold / dismiss the reports filed from the book screens | #192 |

---

## v1.2 — Social

**Goal**: open the product to other people. Everything before it is what there would be to
share; this is where a library stops being private.

**Exit criterion**: a member can follow another, see a feed of what they read, and share a
review — with a visibility gate, a block and a report path that all work before anything is
public.

| Issue | Topic | Depends on |
|---|---|---|
| [#200](https://github.com/zelytra/Librarius/issues/200) | ✅ Follow relationship: data model and API — `user_follow` (V18) and `PUT`/`DELETE /api/users/{id}/follow`, plus the caller's own following/followers lists; what a mutual follow unlocks is #201, the find-people screens are #202 | — |
| [#201](https://github.com/zelytra/Librarius/issues/201) | Public account preference and the mutual-follow visibility gate | #200 |
| [#202](https://github.com/zelytra/Librarius/issues/202) | Find people: search, follow and followers screens | #200, #201 |
| [#203](https://github.com/zelytra/Librarius/issues/203) | Block a user and hide their content | #200 |
| [#205](https://github.com/zelytra/Librarius/issues/205) | Review visibility: private or shared | #48, #201 |
| [#190](https://github.com/zelytra/Librarius/issues/190) | Reviews on a series | #48 |
| [#206](https://github.com/zelytra/Librarius/issues/206) | Review aggregation for books, and the visibility gate on series reviews | #190, #205 |
| [#207](https://github.com/zelytra/Librarius/issues/207) | Reviews and ratings on the Detail and Series screens | #206 |
| [#208](https://github.com/zelytra/Librarius/issues/208) | Report and hide public reviews | #205, #192 |
| [#209](https://github.com/zelytra/Librarius/issues/209) | ✅ Social feed: activity log and API — `feed_event` (V38), `GET /api/feed`; releases are not logged, the feed screen shows the reader's coming releases apart | #200, #201 |
| [#210](https://github.com/zelytra/Librarius/issues/210) | ✅ Social feed screen with reactions and comments — `feed_reaction`, `feed_comment` (V38), the feed tab of `/people` | #209 |
| [#497](https://github.com/zelytra/Librarius/issues/497) | ✅ Member profile pages — `GET /api/users/{id}/profile`, `/people/:id` | #201, #203 |
| [#211](https://github.com/zelytra/Librarius/issues/211) | Notify on a comment received on a review — **done** in-app with the bell (#516, V41); push stays with #69 | #69, #210 |

---

## Tracking

Ticking a box here when an issue closes is not necessary — GitHub is the source of truth.
At the **end of every milestone**, however:

1. Update [INVENTORY](INVENTORY.md) (debt cleared / discovered).
2. Review the dependencies of the next milestone.
3. Tag `main` with `v0.x.0` once the milestone is complete.
