#!/usr/bin/env bash
# Deploys a released version of Pagivore to production (#709).
#
# Installed on histeria as /usr/local/bin/pagivore-deploy and reached only through the
# release workflow's SSH key, whose authorized_keys line forces this command:
#
#   restrict,command="/usr/local/bin/pagivore-deploy" ssh-ed25519 AAAA… pagivore-release
#
# Its only input is the command the client asked for, SSH_ORIGINAL_COMMAND, which must be
# exactly `deploy X.Y.Z`: anything else is refused before a single command runs. It fetches
# the chart packaged with that GitHub release — production values included — and deploys
# the images the same tag published: librarius-web:prod-X.Y.Z (built for pagivore.fr) and
# librarius-api:X.Y.Z. Its output is the release workflow's job log.
set -euo pipefail

REPOSITORY=zelytra/Librarius
NAMESPACE=pagivore
RELEASE=pagivore
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

request=${SSH_ORIGINAL_COMMAND:-}
semver='(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
if [[ ! $request =~ ^deploy\ ($semver)$ ]]; then
  echo "refused: expected 'deploy X.Y.Z', got '${request}'" >&2
  exit 2
fi
version=${BASH_REMATCH[1]}

# Two tags pushed together must not interleave their upgrades.
exec 9>"${PAGIVORE_DEPLOY_LOCK:-/run/lock/pagivore-deploy.lock}"
flock -w 900 9

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

echo "── Fetching the v${version} chart"
curl -fsSL --retry 5 --retry-delay 10 --retry-all-errors -o "$work/chart.tgz" \
  "https://github.com/${REPOSITORY}/releases/download/v${version}/librarius-${version}.tgz"
tar -xzf "$work/chart.tgz" -C "$work"
chart="$work/librarius"

echo "── Deploying ${version} to production"
helm upgrade --install "$RELEASE" "$chart" \
  --namespace "$NAMESPACE" \
  -f "$chart/values-production.yaml" \
  --set web.image.tag="prod-${version}" \
  --set api.image.tag="${version}" \
  --wait --timeout 10m

revision=$(helm history "$RELEASE" --namespace "$NAMESPACE" --max 1 | awk 'NR == 2 { print $1 }')
echo "── Waiting for the Keycloak setup (revision ${revision})"
if ! kubectl -n "$NAMESPACE" wait --for=condition=complete "job/${RELEASE}-keycloak-setup-${revision}" --timeout=900s; then
  kubectl -n "$NAMESPACE" logs "job/${RELEASE}-keycloak-setup-${revision}" --tail=100 || true
  echo "the Keycloak setup Job did not complete" >&2
  exit 1
fi

kubectl -n "$NAMESPACE" get pods
echo "── Production runs ${version}"
