# Working documentation — Librarius

Documentation aimed at the **agents** and contributors picking the project up.
It complements the public documentation (`docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md`)
by describing *what the code actually is*, the working rules and the scope left to build.
`docs/GUIDE.md` is the odd one out and is not for this audience: it is the guide for the
people **using** the application, and it is written in French.

## What to open, and when

`CLAUDE.md` is enough to start. Open one of these when the task touches its subject, at the
section it needs: they are references, too long to be read before every change.

| # | Document | Read it when |
|---|---|---|
| 1 | [INVENTORY](INVENTORY.md) | Auditing or planning: what really exists, what is missing, the debt already identified |
| 2 | [CONVENTIONS](CONVENTIONS.md) | A rule of `CLAUDE.md` needs its detail: UI/UX, labels, bundle budget, code style, tests |
| 2b | [WORKFLOW](WORKFLOW.md) | Triaging a report, measuring, releasing, delegating to sub-agents |
| 3 | [PRODUCT](PRODUCT.md) | Functional work: personas, screens, journeys, business rules |
| 4 | [ARCHITECTURE](ARCHITECTURE.md) | Technical work: modules, flows, dependencies, structural decisions |
| 5 | [DATA-MODEL](DATA-MODEL.md) | Any change to the schema or to an entity |
| 6 | [API](API.md) | Adding or changing an endpoint, front↔back contract |
| 7 | [ROADMAP](ROADMAP.md) | Choosing the next task: milestones, priorities, dependencies |
| 8 | [MOBILE](MOBILE.md) | Anything touching `apps/mobile`: how the web bundle is shared, and why sign-in does not work in the container yet |

## Update rule

These documents are **living**. A PR that changes behaviour, the schema or the API
contract updates the relevant document **in the same PR**. A PR that closes an issue
ticks the matching line in [ROADMAP](ROADMAP.md).

If a document contradicts the code, **the code wins**: fix the document and flag the
discrepancy in the PR description.
