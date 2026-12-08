# Deployment

This page is intentionally short: the full guide —
[`docs/DEPLOYMENT.md`](https://github.com/zelytra/Librarius/blob/main/docs/DEPLOYMENT.md) —
already covers this in depth and is kept current as the deployment changes, right down to
rollback and disaster recovery. Forking a second copy here would only end up disagreeing
with it.

## The short version

- Two Docker images — the Quarkus API and an nginx-served build of the web app — are pushed
  to GHCR: on every merge into `main` (then deployed straight to the **staging**
  environment) and on every `vX.Y.Z` tag (versioned; a final tag also deploys
  **production**).
- Staging runs at <https://librarius.zelytra.fr>, on a small Kubernetes (k3s) cluster,
  deployed through the Helm chart in `infra/helm/librarius/`.
- Production runs at <https://pagivore.fr>, on a cluster of its own (a single-node k3s in an
  LXC on histeria, behind the host nginx), with its own database, realm and secrets. It is
  deployed by every final `vX.Y.Z` tag (pre-releases do not deploy) with
  `values-production.yaml` — a light profile that has to fit beside the other stacks on
  that host. The release workflow reaches the host over an SSH key that can run the
  deploy script and nothing else.
  Production is backed up every night, encrypted, to a Garage (S3) store on another host,
  and a restore has been drilled.
- Alerting is for production only (#727): the `uptime` workflow probes pagivore.fr every
  15 minutes and opens an issue when it stops answering. Staging is not watched, and the
  chart's Prometheus + Alertmanager ship off (`monitoring.enabled: false`).
- Both deployments roll with zero downtime; database migrations run automatically at API
  startup, before the new version takes traffic.
- The chart is hardened (#575): Keycloak's admin console is not routed, pods run without
  privileges behind network policies, the realm locks accounts after failed passwords, and
  nginx sends a Content-Security-Policy. `.github/workflows/chart.yml` checks the rendered
  manifests; the admin console is reached with `kubectl port-forward`.
  The anonymous cover proxy can be rate-limited per client address
  (`ingress.coverRateLimit`, off until the cluster is checked to keep that address — #588).
- Only production is indexed by search engines (#740): `web.indexable` is on in
  `values-production.yaml` alone; any other instance answers `robots.txt` with `Disallow: /`
  and `X-Robots-Tag: noindex`. The web image compresses and caches through
  `apps/web/site.conf`, which the chart's server block includes (#739).

## For the rest

[`docs/DEPLOYMENT.md`](https://github.com/zelytra/Librarius/blob/main/docs/DEPLOYMENT.md)
covers, among other things: publishing and pulling the images, cluster secrets and their
rotation, monitoring and alerting, automated backups and how to restore from one, GDPR
account deletion, and rolling back a bad release. If you are about to deploy or operate
Librarius rather than just read its code, that document — not this page — is the one to
follow.
