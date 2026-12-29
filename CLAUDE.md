# Librarius — project instructions

**Pagivore** (code name *Librarius*) is a personal library for books and manga. Copy a member
reads says Pagivore; code, packages, chart, realm and database keep `librarius`. The PWA is the
only supported client: `apps/mobile` is kept building, with no store release planned.

This file holds what the code does not say. The rest is in [`.claude/docs/`](.claude/docs/README.md)
— **open a document only when the task touches its subject**:

| Touching | Read |
|---|---|
| a screen | [CONVENTIONS § 0 UI/UX](.claude/docs/CONVENTIONS.md#uiux-good-practices) |
| an endpoint, a DTO | [API](.claude/docs/API.md), the section of that resource |
| the schema | [DATA-MODEL](.claude/docs/DATA-MODEL.md), the tables concerned |
| imports, search, sign-in | the matching page of [`docs/wiki/`](docs/wiki/Home.md) |
| the chart, a deploy, a cluster secret | [DEPLOYMENT](docs/DEPLOYMENT.md), the section concerned |
| issues, labels, merging, releasing | [WORKFLOW](.claude/docs/WORKFLOW.md) |

They are long: search them by heading rather than reading them whole. Where one contradicts the
code, the code wins; fix the document in the same change.

## Commands

```bash
pnpm install                       # pnpm 11, Node 24
pnpm infra:up                      # postgres :5432, keycloak :8081 (alice/alice, bob/bob)
pnpm api:dev                       # :8080
pnpm web:dev                       # :5173, proxies /api
```

While working, run only the tests of what you change (`./mvnw -B test -Dtest=FooTest`,
`pnpm --filter @librarius/web exec vitest run <path>`). Before a pull request is marked ready,
run the whole gate of each side it touches; the two can run at the same time:

```bash
pnpm web:lint && pnpm --filter @librarius/web typecheck && pnpm web:test && pnpm web:build && node apps/web/scripts/check-bundle-size.mjs
```

```bash
cd apps/api && ./mvnw -B verify
```

- API tests need Docker (in a cloud session, start `dockerd` first) and port 8081 free, so stop
  `pnpm infra:up` before them.
- **They rewrite `openapi/` with test-only endpoints.** Run `git checkout -- openapi/` after them.
- After a change to a resource or a DTO, regenerate the client from a clean build, or the
  `openapi-sync` check fails:

```bash
cd apps/api && ./mvnw -B clean package -DskipTests && cd ../web && pnpm gen:api
```

- The browser journeys (`pnpm e2e`) are not in CI: run them when a change touches one.

## Rules that hold everywhere

- **Smallest change that solves the request**, with what the repository already has. A good idea
  outside the request becomes an issue.
- **Test first.** See the test fail for the right reason, then write the code. Cover the edge
  cases, the errors and another member's data. A test is never deleted, skipped or loosened to
  get green, because CI is what allows merging without a human review.
- **Every resource is `@Authenticated` and every read of a member's data filters on
  `CurrentUser.id()`.** Showing one member another's data is the worst bug this app can have.
  An exception is an explicit decision, documented in the API page.
- **No secret** in the repository, the web bundle or a command's output.
- **The schema changes through a new `V<n>__description.sql`.** A migration that has shipped is
  never edited, comments included: Flyway's checksum covers the whole file and every existing
  database would refuse to start.
- `apps/web/src/api/generated/` is generated: never edit it by hand.
- **A screen change is looked at in a real browser at phone width** before it is called done;
  what was not seen is said in the report.
- **An import works from the member's pseudo alone**, read by the server (#653). The
  browser collector and file uploads are fallbacks for what a server cannot reach, never the
  first design nor the reason a pseudo import stays incomplete.

## Language

Everything in the repository is in English: code, comments, documentation, commits, pull
requests, issues. Exchanges with the owner, reports included, are in French. The application
ships in French and English: author the copy in `fr.json`, add the same key to `en.json`, no text
hard-coded in a screen.

## From a request to staging

1. A fix or request the owner reports becomes a labelled GitHub issue before work starts, so a
   session cut short leaves a trace. Ask only what the code, the docs or a sensible default
   cannot settle, with a recommended answer; write the answers into the issue.
2. One branch per change, cut from an up-to-date `main`, never a commit on `main`. Open the pull
   request as a draft early. Its title is a conventional commit, since it is squashed into one.
3. The same pull request updates the documents it makes stale: `docs/wiki/` for developers (it is
   published to the GitHub wiki on merge; never edit the wiki itself), `.claude/docs/` for agents.
4. The agent follows its pull request, fixes what goes red, and squash-merges it itself once every
   check is green and it has no conflict (the owner's standing authorisation, #509). Never on red:
   a merge into `main` deploys to staging, https://librarius.zelytra.fr. It then follows that deploy.
5. The report says what was done, what was measured, what was not verified, what is left.

Commits are made as `Claude` / `noreply@anthropic.com`, with no tooling signature or trailer in
commits, pull requests or issues.

**"Deploy a tag"** releases to production, https://pagivore.fr, where members' data is real: never
tag unasked. The agent picks the version itself —
[WORKFLOW § 4](.claude/docs/WORKFLOW.md#4-merge-on-green-then-watch-the-deploy). Reports from the
app's `/admin` list are also closed in the app —
[WORKFLOW § 1](.claude/docs/WORKFLOW.md#1-feedback-goes-into-issues-first).
