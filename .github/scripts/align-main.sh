#!/usr/bin/env bash
#
# Commits the chart version and the new changelog section to `main` once a release is
# published (#797). This is the one commit `main` takes without a pull request: the branch
# ruleset lets deploy keys bypass its pull-request rule, and the release workflow holds the
# only one with write access (`RELEASE_DEPLOY_KEY`).
#
# The commit is cut from the current `main`, not from the tag: `main` may already have
# moved on, and a commit based on the tag would revert whatever landed in between. The
# files are therefore produced again on top of `main`, and the whole thing is retried when
# `main` moves between the fetch and the push.
#
# Usage: align-main.sh <version> <notes-file> <tag>   # e.g. align-main.sh 1.4.2 notes.md v1.4.2
#
# Run from the repository root. Idempotent: a re-run on an aligned `main` pushes nothing.
set -euo pipefail

version=${1:?usage: align-main.sh <version> <notes-file> <tag>}
notes=$(realpath "${2:?usage: align-main.sh <version> <notes-file> <tag>}")
tag=${3:?usage: align-main.sh <version> <notes-file> <tag>}
attempts=${ALIGN_ATTEMPTS:-3}

subject="chore(release): align the chart and changelog with ${tag}"
heading=$(head -n 1 "$notes")

for attempt in $(seq 1 "$attempts"); do
  git fetch -q --no-tags origin +refs/heads/main:refs/remotes/origin/main
  git checkout -q --force -B release-align refs/remotes/origin/main

  bash .github/scripts/sync-version.sh "$version" > /dev/null
  # A re-run must not add the section twice.
  if ! grep -qxF -- "$heading" CHANGELOG.md; then
    awk -v notes="$notes" '
      { print }
      /^<!-- releases:start -->$/ && !inserted {
        print ""
        while ((getline line < notes) > 0) print line
        inserted = 1
      }
    ' CHANGELOG.md > CHANGELOG.next
    mv CHANGELOG.next CHANGELOG.md
  fi

  if git diff --quiet -- CHANGELOG.md infra/helm/librarius; then
    echo "Nothing to align, main already matches ${tag}."
    exit 0
  fi

  git add CHANGELOG.md infra/helm/librarius/Chart.yaml infra/helm/librarius/values.yaml
  git commit -q -m "$subject" \
    -m "Written by the release workflow: the chart version, the default image tags and the changelog now say what ${tag} published."

  if git push -q origin HEAD:refs/heads/main; then
    echo "main aligned with ${tag}: $(git rev-parse --short HEAD)"
    exit 0
  fi
  echo "::warning::main moved during the push (attempt ${attempt}/${attempts}), retrying on top of it"
done

echo "::error::Could not push the alignment to main after ${attempts} attempts" >&2
exit 1
