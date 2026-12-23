#!/usr/bin/env bash
# Pushes the tested image, signs it, and writes the version tag in OCIR last.
#
# The order is the contract. The tool that proposes a new version reads only the version tag in OCIR, so
# when that tag exists, ECR holds the same digest and each OCIR copy has a signature that was verified:
#   1. OCIR, three regions, under sha-<commit>     2. ECR, under the version tag
#   3. sign and verify the three OCIR copies       4. OCIR, the version tag, us-sanjose-1 last
# ECR gets no signature: its tags cannot change, and a second signature writes the same tag again.
#
# The version tag is <branch>-<build time>-<12 hex of the commit>. A run that failed can run again: it
# gets a new build time. A second run of an OLD commit also gets a new build time, so it looks newer.
#
# This repository is public, and so is the log of each run. The registry account is the first part of the
# login, <account>/<user>. It is read from there and masked, so no file and no log line shows it.
#
# Env: LAYOUT, DIGEST, IMAGE (telimatic/<unit>), OCIR_USERNAME, OCIR_TOKEN, ECR_REGISTRY, AWS
# credentials, GITHUB_REF, GITHUB_SHA, GITHUB_WORKFLOW_REF, GITHUB_OUTPUT. RETRY_SECONDS (default 10).
set -euo pipefail
: "${LAYOUT:?}" "${DIGEST:?}" "${IMAGE:?}" "${ECR_REGISTRY:?}"
: "${GITHUB_REF:?}" "${GITHUB_SHA:?}" "${GITHUB_WORKFLOW_REF:?}" "${GITHUB_OUTPUT:?}"
fail() { echo "::error title=app-image publish::$1"; exit 1; }
if [ -z "${OCIR_USERNAME:-}" ] || [ -z "${OCIR_TOKEN:-}" ]; then
  fail "the OCIR login is empty. The job needs the GitHub environment that holds it."
fi
account="${OCIR_USERNAME%%/*}"
if [ -z "${account}" ] || [ "${account}" = "${OCIR_USERNAME}" ]; then fail "the OCIR user is not <account>/<user>."; fi
echo "::add-mask::${account}"

branch="${GITHUB_REF#refs/heads/}"
if [ "${branch}" = "${GITHUB_REF}" ] || ! [[ "${branch}" =~ ^[a-z][a-z-]*[a-z]$ ]]; then
  fail "'${GITHUB_REF}' is not a deploy branch (lower-case letters and hyphens)."
fi
[[ "${GITHUB_WORKFLOW_REF}" == *"@${GITHUB_REF}" ]] || fail "the workflow file is from ${GITHUB_WORKFLOW_REF}, not from ${GITHUB_REF}."
tag="${branch}-$(date +%s)-${GITHUB_SHA:0:12}"
regions=(iad.ocir.io phx.ocir.io us-sanjose-1.ocir.io)
src="ocidir://${LAYOUT}@${DIGEST}"

DOCKER_CONFIG="$(mktemp -d)"; export DOCKER_CONFIG
trap 'rm -rf "${DOCKER_CONFIG}"' EXIT

retry() { # $1 = what, the rest = the command. Each command here can safely run again.
  local what="$1" attempt; shift
  for attempt in 1 2 3 4; do
    if "$@"; then return 0; fi
    echo "  ${what}: attempt ${attempt}/4 failed"
    if [ "${attempt}" -lt 4 ]; then sleep $((attempt * ${RETRY_SECONDS:-10})); fi
  done
  fail "${what} failed 4 times"
}
same_digest() { [ "$(regctl image digest "$1")" = "${DIGEST}" ]; }
put() { # $1 = source, $2 = target tag; then read the target back
  retry "copy to $2" regctl image copy "$1" "$2"
  retry "read back $2 as ${DIGEST}" same_digest "$2"
}

for host in "${regions[@]}"; do
  printf '%s' "${OCIR_TOKEN}" | docker login "${host}" --username "${OCIR_USERNAME}" --password-stdin >/dev/null
done
aws ecr get-login-password | docker login "${ECR_REGISTRY}" --username AWS --password-stdin >/dev/null

for host in "${regions[@]}"; do put "${src}" "${host}/${account}/${IMAGE}:sha-${GITHUB_SHA}"; done
put "${src}" "${ECR_REGISTRY}/${IMAGE}:${tag}"
for host in "${regions[@]}"; do
  ref="${host}/${account}/${IMAGE}@${DIGEST}"
  retry "sign ${ref}" cosign sign --yes "${ref}"
  retry "verify ${ref}" cosign verify "${ref}" --output text \
    --certificate-identity "https://github.com/${GITHUB_WORKFLOW_REF}" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com
done
for host in "${regions[@]}"; do put "${host}/${account}/${IMAGE}@${DIGEST}" "${host}/${account}/${IMAGE}:${tag}"; done

echo "tag=${tag}" >> "${GITHUB_OUTPUT}"
echo "app-image: published ${IMAGE}:${tag} ${DIGEST}"
