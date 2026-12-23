#!/usr/bin/env bash
# Refuses to publish a tree that is not the commit that the tag, the label and the signature name.
# Those three come from the run (GITHUB_SHA), and nothing else ties them to the files on disk: a
# caller that checks out another ref would publish that code under the name of this commit.
#
# Only a push and a run by hand publish. In a workflow_run or a pull_request_target job GITHUB_SHA is
# the head of the default branch, not the commit that the job is about.
#
# Env: CONTEXT, GITHUB_SHA, GITHUB_EVENT_NAME. Exit 0: the tree is that commit. 1: it is not.
set -euo pipefail
: "${CONTEXT:?}" "${GITHUB_SHA:?}" "${GITHUB_EVENT_NAME:?}"
fail() { echo "::error title=app-image source::$1"; exit 1; }
case "${GITHUB_EVENT_NAME}" in push|workflow_dispatch) ;; *) fail "a '${GITHUB_EVENT_NAME}' run does not publish; use push or workflow_dispatch" ;; esac
head="$(git -C "${CONTEXT}" rev-parse HEAD)" || fail "'${CONTEXT}' is not in a git checkout"
[ "${head}" = "${GITHUB_SHA}" ] || fail "the checkout is at ${head} and the run is for ${GITHUB_SHA}"
# New files count too: the build copies them into the image. Ignored files do not (.dockerignore has them).
changed="$(git -C "${CONTEXT}" status --porcelain --untracked-files=normal)" || fail "git status failed"
[ -z "${changed}" ] || fail "the checkout has files that are not in the commit: ${changed//$'\n'/, }"
echo "app-image: the checkout is ${head}, with no change"
