# Working method

How a request becomes a merged change on this project. [CONVENTIONS](CONVENTIONS.md) says how
the code, the commits and the pull requests are written; this page says in what order things
happen, and why.

## 1. Feedback goes into issues first

Every fix or request the owner reports is written into a GitHub issue **before** any work on
it starts — so a session cut short, or a fix that misses part of the request, leaves a trace.

- One issue per distinct thing. A message listing seven remarks becomes seven issues.
- Search for an existing issue first; comment on it rather than opening a duplicate.
- The issue states the report in the owner's terms, the cause once it is known, what is
  expected, and how it will be checked.
- **A spec that is unclear, imprecise or improvable is clarified first** (#627): ask the person
  you are working with — a few targeted questions, each with its options and a recommended
  default — before any work starts, and write the answers into the issue. Ask only what the
  code, the docs or a sensible default cannot settle; when nothing needs asking, carry out the
  task normally. A request that is still ambiguous after that is recorded with the reading
  taken, written in the issue and repeated to the owner.
- A part of a request that is left out is split into its own issue, never dropped silently.
- **A report from the app is closed in the app too** ([#736](https://github.com/zelytra/Librarius/issues/736)):
  once an agent has dealt with a report from the `/admin` feedback list (read through
  `GET /api/agent/feedback`, see [API § Reports and admin](API.md#reports-and-admin-488491)),
  it sets that report's status with `PUT /api/agent/feedback/{id}/status` and the
  `X-Api-Key` header: `HANDLED` once the fix is live on the environment the report came
  from, `IRRELEVANT` when there is nothing to act on. A report whose fix is merged but not
  yet deployed there stays `SEEN` until the deploy. The final report to the owner names
  each report, its new status and the issue or pull request behind it.
- **Every issue is labelled when it is written** ([#540](https://github.com/zelytra/Librarius/issues/540)):
  one priority, one type and every area it touches — the set is in
  [CONVENTIONS § 3](CONVENTIONS.md#labels). The owner's "high / medium / low priority" maps to
  `P1` / `P2` / `P3`; `P0` is kept for what blocks a release or is exploitable.

## 2. Measure before fixing

"It works badly" is not a specification. Before changing behaviour that is judged on its
results — search relevance, statistics, an import — reproduce it and write the figures down
in the issue:

- run the real thing (the local stack against real providers, a real export file);
- keep the script and the queries, so the same run can be repeated after the change;
- report what was measured, including what could not be checked and why.

The search overhaul ([#404](https://github.com/zelytra/Librarius/issues/404)) is the
reference: 38 real queries run before, and again after each step.

## 3. One branch, one pull request per batch

- Cut the branch from an up-to-date `main`; never commit on `main`.
- **Open the pull request first** ([#505](https://github.com/zelytra/Librarius/issues/505)): as
  soon as the issues are written and the branch exists, push it and open a **draft** pull
  request that lists the issues it will close. The work is then visible from its first step,
  and a session cut short leaves its state on GitHub rather than in a container.
- **Commit and push often**: every step that is green — a test and the code that passes it, a
  fix measured, a doc updated — is its own commit, pushed at once. Never sit on a pile of
  uncommitted changes; the pull request is marked ready when the batch is done.
- Work test-first ([CONVENTIONS § 0](CONVENTIONS.md#0-engineering-rules)): the failing test,
  then the code, then the refactor. Each fixed or added behaviour is locked by a test
  (`vitest`, `@QuarkusTest`), its edge cases and its cross-user case included.
- Keep the change as small as the request allows: no speculative abstraction, no dependency
  that is not needed.
- A screen change meets the UI/UX rules of CONVENTIONS § 0 and is looked at in a browser at
  phone width before the pull request opens.
- Run the quality gate before every push (commands in `CLAUDE.md`).
- A change to a resource or a DTO regenerates the client from a **clean** build
  (`./mvnw -B clean package -DskipTests`, then `pnpm gen:api`): a stale `target/` leaks test
  classes into the schema.
- The pull request carries the labels of the issues it closes, so the board reads the same
  whichever of the two is looked at.
- The pull request closes its issues (`Closes #n`) and updates the documentation it makes
  stale in the same change: `docs/wiki/` for developers, `.claude/docs/` for agents.

## 4. Merge on green, then watch the deploy

Dependabot pull requests are part of the work: a green one is merged; a red one is fixed —
the bump applied on an agent branch with the code it needs, the gates run, and the
Dependabot pull request left to close itself once the versions are on `main`.

- **The agent follows its pull request to the end** ([#509](https://github.com/zelytra/Librarius/issues/509)):
  once the batch is pushed it subscribes to the pull request's activity, fixes every check
  that goes red and every review finding that is real, and **squash-merges the pull request
  itself as soon as every check is green and it has no conflict** — the owner's standing
  authorisation, which needs no new question. It then follows the staging deploy and reports.
- A pull request is merged (squash) only when every CI check is green, on its current head.
- A red check is root-caused and fixed, never skipped or retried blindly.
- Merging into `main` deploys to staging: follow `cd.yml` to its end. The end-to-end journeys
  are not in CI (#439): run `pnpm e2e` before merging a change that touches one.
- What could only be checked by tests, and not by eye in a browser, is said so in the report.
- **"Deploy a tag" means the agent picks the version itself** ([#725](https://github.com/zelytra/Librarius/issues/725)):
  no question asked. From the commits on `main` since the last final tag (`git log vX.Y.Z..origin/main`),
  SemVer over the conventional commits: a breaking change (`!` or `BREAKING CHANGE`) bumps
  MAJOR, at least one `feat` bumps MINOR, anything else (`fix`, `docs`, `chore`, `ci`…) bumps
  PATCH. `chore(release)` commits and pre-releases (`-rc.N`) do not count. Every open pull request
  the release should carry is merged first; then tag `main` (an annotated `vX.Y.Z`, see
  [DEPLOYMENT § Versioning](../../docs/DEPLOYMENT.md#versioning-and-releases)), follow `release.yml`
  and the production deploy to their end — the workflow commits the `chore(release)` alignment to
  `main` itself, there is no pull request to merge ([#797](https://github.com/zelytra/Librarius/issues/797)) — and report the version chosen and why.

## 5. Delegating to sub-agents

Only when the owner asks for it. The session that received the request stays responsible
for the result: it orchestrates, it does not hand over the thinking.

1. **Diagnose and design first.** The orchestrator measures the problem, picks the solution
   and writes the issues. Sub-agents implement a design; they do not choose it.
2. **Fix the shared contract before fanning out**: the data shape every part depends on, and
   recorded real payloads as test fixtures, committed before any agent starts.
3. **One agent per independent part**, each in its own worktree, each owning named files and
   told which files belong to others. Parts that depend on the others' results come after.
4. **Match the model to the difficulty**: a cheaper model for a well-specified, mechanical
   part; the most capable one for the part where judgement decides the outcome.
5. **Brief with facts, not intentions**: what was verified against the live system, the exact
   expected behaviour, the tests to write, the commands allowed (parallel agents must not run
   suites that share ports), and what to report back.
6. **Verify independently.** An agent's "tests pass" is a claim: merge its branch, rerun the
   suites, and rerun the measurement of step 2 on the real system. Fixtures hide what a live
   run shows.
7. **Iterate on evidence**: send the same agent the concrete defects the live run showed,
   with the queries and the results, until the measurement is good.

## 6. Reporting

Tell the owner what was done, what was measured, what was not verified, and what is left —
in that order, in French, in plain terms. A known weakness is stated, with its issue number.
