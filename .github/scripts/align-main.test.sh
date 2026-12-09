#!/usr/bin/env bash
# Exercises align-main.sh against a throwaway repository and its bare `origin`, since the
# real one only ever runs on a tag (#797): the alignment lands on `main` as one commit, a
# second run changes nothing, and a commit pushed to `main` after the tag is kept.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

git init -q --bare -b main "$work/origin.git"
git clone -q "$work/origin.git" "$work/seed" 2>/dev/null
cd "$work/seed"
mkdir -p .github/scripts infra/helm/librarius
cp "$here/sync-version.sh" .github/scripts/
printf '# Changelog\n\n<!-- releases:start -->\n\n## [0.1.0]\n' > CHANGELOG.md
printf 'name: librarius\nversion: 0.1.0\nappVersion: "0.1.0"\n' > infra/helm/librarius/Chart.yaml
printf 'web:\n  image:\n    tag: "0.1.0"\n' > infra/helm/librarius/values.yaml
git add -A && git commit -qm "chore: seed" && git push -q origin main
git tag v0.2.0 && git push -q origin v0.2.0

# `main` moves on after the tag, as it does while the release builds its images.
echo later > later.txt && git add later.txt && git commit -qm "feat: landed after the tag"
git push -q origin main

# The release job's checkout: the tag, detached, with the notes beside it.
git clone -q "$work/origin.git" "$work/job" 2>/dev/null
cd "$work/job"
git checkout -q v0.2.0
printf '## [0.2.0]\n\n- the notes\n' > release-notes.md

bash "$here/align-main.sh" 0.2.0 release-notes.md v0.2.0

main() { git --git-dir="$work/origin.git" "$@"; }
test "$(main log -1 --format=%s main)" = "chore(release): align the chart and changelog with v0.2.0"
test "$(main log -1 --format=%s main~1)" = "feat: landed after the tag"
main show main:later.txt | grep -q later
main show main:infra/helm/librarius/Chart.yaml | grep -q '^version: 0.2.0$'
main show main:infra/helm/librarius/values.yaml | grep -q 'tag: "0.2.0"'
# The new section sits right under the marker, above the previous release.
main show main:CHANGELOG.md | sed -n '4,6p' | grep -q '^## \[0.2.0\]$'
test "$(main show main:CHANGELOG.md | grep -c '^## \[0.2.0\]$')" -eq 1
# Untracked release files are never committed.
! main show main:release-notes.md >/dev/null 2>&1

# A second run, e.g. a re-run of the job: `main` already says 0.2.0, nothing is pushed.
before=$(main rev-parse main)
bash "$here/align-main.sh" 0.2.0 release-notes.md v0.2.0
test "$(main rev-parse main)" = "$before"

# A push refused once — `main` moved under the job — is retried on top of the new `main`.
printf '## [0.3.0]\n\n- more notes\n' > release-notes.md
cat > "$work/origin.git/hooks/pre-receive" <<HOOK
#!/usr/bin/env bash
[ -e "$work/refused" ] && exit 0
touch "$work/refused"
echo "main moved" >&2
exit 1
HOOK
chmod +x "$work/origin.git/hooks/pre-receive"
bash "$here/align-main.sh" 0.3.0 release-notes.md v0.3.0
test -e "$work/refused"
test "$(main log -1 --format=%s main)" = "chore(release): align the chart and changelog with v0.3.0"

# A main that keeps refusing fails the job rather than leaving it green in silence.
printf '#!/usr/bin/env bash\nexit 1\n' > "$work/origin.git/hooks/pre-receive"
printf '## [0.4.0]\n' > release-notes.md
if ALIGN_ATTEMPTS=2 bash "$here/align-main.sh" 0.4.0 release-notes.md v0.4.0 2>/dev/null; then
  echo "expected a failure when main never accepts the push" >&2
  exit 1
fi

echo "align-main: ok"
