#!/usr/bin/env bash
# Exercises pagivore-deploy.sh against stub `curl`, `helm` and `kubectl` (#709). The script
# is the only thing the release workflow's SSH key may run on histeria, so what it refuses
# matters as much as what it does.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A release chart as `helm package` lays it out: librarius/ with the production values.
mkdir -p "$work/pkg/librarius"
echo 'domain: pagivore.fr' > "$work/pkg/librarius/values-production.yaml"
tar -czf "$work/chart.tgz" -C "$work/pkg" librarius

mkdir "$work/bin"
cat > "$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
echo "curl $*" >> "$STUB_LOG"
out=""
while [ $# -gt 0 ]; do
  [ "$1" = "-o" ] && { out=$2; shift; }
  shift
done
cp "$STUB_CHART" "$out"
STUB
cat > "$work/bin/helm" <<'STUB'
#!/usr/bin/env bash
echo "helm $*" >> "$STUB_LOG"
if [ "$1" = "upgrade" ]; then
  for a in "$@"; do
    case $a in */values-production.yaml) test -f "$a" || { echo "missing $a" >&2; exit 1; } ;; esac
  done
fi
if [ "$1" = "history" ]; then printf 'REVISION\tSTATUS\n7\tdeployed\n'; fi
STUB
cat > "$work/bin/kubectl" <<'STUB'
#!/usr/bin/env bash
echo "kubectl $*" >> "$STUB_LOG"
STUB
chmod +x "$work/bin/"*

export STUB_LOG="$work/calls.log" STUB_CHART="$work/chart.tgz"
export PAGIVORE_DEPLOY_LOCK="$work/deploy.lock"
deploy() { PATH="$work/bin:$PATH" SSH_ORIGINAL_COMMAND="$1" bash "$here/pagivore-deploy.sh"; }

fail() { echo "FAIL: $*" >&2; exit 1; }

# ── Refused: anything but `deploy X.Y.Z`, before a single command runs ────────────────────
for request in "" "ls" "deploy" "deploy 1.2" "deploy 1.2.3-rc.1" "deploy v1.2.3" \
               "deploy 01.2.3" "deploy 1.2.3; id" "deploy 1.2.3 && id" "deploy \$(id)" \
               "deploy 1.2.3 --set x=y" "sh -c id"; do
  : > "$STUB_LOG"
  if deploy "$request" 2>/dev/null; then fail "accepted '$request'"; fi
  [ -s "$STUB_LOG" ] && fail "'$request' ran: $(cat "$STUB_LOG")"
done
echo "ok    refuses every request but 'deploy X.Y.Z', running nothing"

# ── Accepted: the release's own chart, its production values, the matching images ─────────
: > "$STUB_LOG"
deploy "deploy 1.2.3" > /dev/null || fail "refused 'deploy 1.2.3'"
grep -q '^curl .*https://github.com/zelytra/Librarius/releases/download/v1.2.3/librarius-1.2.3.tgz' "$STUB_LOG" \
  || fail "did not fetch the v1.2.3 chart: $(cat "$STUB_LOG")"
upgrade=$(grep '^helm upgrade' "$STUB_LOG") || fail "no helm upgrade"
for expected in "--install pagivore" "--namespace pagivore" "values-production.yaml" \
                "--set web.image.tag=prod-1.2.3" "--set api.image.tag=1.2.3" "--wait"; do
  [[ $upgrade == *"$expected"* ]] || fail "helm upgrade lacks '$expected': $upgrade"
done
grep -q '^kubectl -n pagivore wait --for=condition=complete job/pagivore-keycloak-setup-7' "$STUB_LOG" \
  || fail "did not wait for this revision's Keycloak setup Job: $(cat "$STUB_LOG")"
echo "ok    deploys the release chart with prod-X.Y.Z web and X.Y.Z api, then waits for the setup Job"

# ── A failed upgrade fails the deploy ─────────────────────────────────────────────────────
cat > "$work/bin/helm" <<'STUB'
#!/usr/bin/env bash
echo "helm $*" >> "$STUB_LOG"
[ "$1" = "upgrade" ] && exit 1
exit 0
STUB
if deploy "deploy 1.2.3" > /dev/null 2>&1; then fail "a failed helm upgrade reported success"; fi
echo "ok    a failed upgrade fails the deploy"

echo "pagivore-deploy: all checks passed"
