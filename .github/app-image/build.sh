#!/usr/bin/env bash
# Builds the app image ONE time, into an OCI layout on disk. test-image.sh tests those bytes and
# publish.sh pushes those bytes, so the image that is signed is the image that was tested.
#
# No registry login and no cloud identity exists when this runs, and the build gets no secret.
#
# Env: CONTEXT, DOCKERFILE, NODE_IMAGE, PLATFORMS, PREPARED (the folder that prepare.py wrote),
# OUT (a new folder), REVISION and SOURCE (labels). Writes OUT/layout, OUT/digest and, for the test,
# loads the image into Docker as app-image-test:<digest>.
set -euo pipefail
: "${CONTEXT:?}" "${DOCKERFILE:?}" "${NODE_IMAGE:?}" "${PLATFORMS:?}" "${PREPARED:?}" "${OUT:?}" "${REVISION:?}" "${SOURCE:?}"
# The build daemon, by digest (moby/buildkit v0.18.2).
BUILDKIT_IMAGE=docker.io/moby/buildkit@sha256:86c0ad9d1137c186e9d455912167df20e530bdf7f7c19de802e892bb8ca16552

mkdir -p "${OUT}"
builder="app-image-$$-${RANDOM}"
trap 'docker buildx rm --force "${builder}" >/dev/null 2>&1 || true' EXIT
docker buildx create --name "${builder}" --driver docker-container --driver-opt "image=${BUILDKIT_IMAGE}" >/dev/null

args=(--build-arg "NODE_IMAGE=${NODE_IMAGE}")
while IFS= read -r line; do args+=(--build-arg "${line}"); done < "${PREPARED}/build-args"

docker buildx build --builder "${builder}" --platform "${PLATFORMS}" --file "${DOCKERFILE}" \
  --provenance=false --sbom=false "${args[@]}" \
  --label "org.opencontainers.image.revision=${REVISION}" \
  --label "org.opencontainers.image.source=${SOURCE}" \
  --label "com.telimatic.node-image=${NODE_IMAGE}" \
  --label "com.telimatic.public-values=$(cat "${PREPARED}/public-values.json")" \
  --metadata-file "${OUT}/metadata.json" \
  --output "type=oci,dest=${OUT}/layout,tar=false" "${CONTEXT}"

digest="$(jq -er '."containerimage.digest"' "${OUT}/metadata.json")"
printf '%s' "${digest}" > "${OUT}/digest"
test_ref="app-image-test:${digest#sha256:}"
regctl image export --platform local --name "${test_ref}" "ocidir://${OUT}/layout@${digest}" "${OUT}/image.tar"
docker load --quiet --input "${OUT}/image.tar" >/dev/null
rm -f "${OUT}/image.tar"
printf '%s' "${test_ref}" > "${OUT}/test-ref"
echo "app-image: built ${digest}"
