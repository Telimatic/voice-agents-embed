#!/usr/bin/env bash
# Runs the image as production does and checks the image contract, with made-up settings:
#   user         a user that is not root
#   node         the Node version of the base image
#   no-settings  no .env file outside node_modules (an example file is allowed)
#   answers      an HTTP answer with any status on PORT, on the address of the container and not
#                only on loopback; read-only root file system, no capability, no new privilege
#   healthy      the health check that the image names says "healthy"
#   stops        it ends by itself after SIGTERM, inside the stop time
# It checks no page: that needs the real settings.
#
# Env: IMAGE (a local ref), NODE_IMAGE, PORT, TEST_ENV_FILE (optional), WRITABLE (paths, space
# separated, optional), STOP_SECONDS, START_SECONDS. Exit 0: the contract holds. 1: it does not.
set -euo pipefail
: "${IMAGE:?}" "${NODE_IMAGE:?}" "${PORT:?}"
START_SECONDS="${START_SECONDS:-120}"; STOP_SECONDS="${STOP_SECONDS:-30}"
fail() { echo "::error title=app-image test::$1"; exit 1; }

name="app-image-test-$$-${RANDOM}"
trap 'docker rm --force --volumes "${name}" >/dev/null 2>&1 || true' EXIT

flags=(--read-only --cap-drop ALL --security-opt no-new-privileges --memory 1g --env "PORT=${PORT}")
if [ -n "${TEST_ENV_FILE:-}" ]; then flags+=(--env-file "${TEST_ENV_FILE}"); fi
for path in ${WRITABLE:-}; do flags+=(--tmpfs "${path}"); done

want="$(printf '%s' "${NODE_IMAGE}" | sed -E 's/.*\/node:([0-9.]+).*/v\1/')"
# The process says who it is: a USER can name root in more than one way (0, 00, root, a name with uid 0).
helper=(--rm --memory 1g --network none --cap-drop ALL)
said="$(docker run "${helper[@]}" --entrypoint node "${IMAGE}" -p 'process.version + " " + process.getuid()')" || fail "node: 'node' does not run in the image"
got="${said%% *}"; user="${said##* }"
[ "${got}" = "${want}" ] || fail "node: the image runs ${got} and the base image is ${want}"
[ "${user}" != 0 ] || fail "user: the image runs as root; set a USER that is not root"

found="$(docker run "${helper[@]}" --cap-add DAC_READ_SEARCH --user 0 --entrypoint find "${IMAGE}" / -xdev \( -path /proc -o -path /sys -o -name node_modules \) -prune -o -type f -name '.env*' ! -name '*example*' -print)" || fail "no-settings: the files of the image cannot be listed"
[ -z "${found}" ] || fail "no-settings: the image holds a settings file: ${found//$'\n'/ }"

docker run --detach --name "${name}" "${flags[@]}" "${IMAGE}" >/dev/null
# Asked from inside the container, first on loopback and then on its own address. A port that is open
# on loopback and refused on the address is open on loopback only (exit 3), however slow the start is:
# loopback answered first, so the app was up when the address refused.
ask="const own=Object.values(require('os').networkInterfaces()).flat().find(i=>!i.internal&&i.family==='IPv4').address;
const get=h=>fetch('http://'+h+':'+process.env.PORT+'/',{redirect:'manual',signal:AbortSignal.timeout(20000)}).then(r=>r.status,e=>e.cause?.code||e.name);
(async()=>{const loop=await get('127.0.0.1'),seen=await get(own);
if(typeof seen==='number')return console.log(seen);process.exit(typeof loop==='number'&&seen==='ECONNREFUSED'?3:1)})()"
deadline=$((SECONDS + START_SECONDS)); status=''
while :; do
  asked=0; status="$(docker exec "${name}" node -e "${ask}" 2>/dev/null)" || asked=$?
  if [ "${asked}" = 0 ]; then break; fi
  if [ "${asked}" = 3 ]; then fail "answers: port ${PORT} is open on loopback only; listen on 0.0.0.0"; fi
  if [ "$(docker inspect --format '{{.State.Running}}' "${name}")" != true ] || [ "${SECONDS}" -ge "${deadline}" ]; then
    docker logs --tail 40 "${name}" 2>&1 || true
    fail "answers: no HTTP answer on port ${PORT} (state: $(docker inspect --format '{{.State.Status}}, exit {{.State.ExitCode}}' "${name}"))"
  fi
  sleep 0.5
done

# An image with no health check says "none" here, and a check that cannot work never says "healthy".
while :; do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${name}")"
  if [ "${health}" != starting ] || [ "${SECONDS}" -ge "${deadline}" ]; then break; fi
  sleep 0.5
done
[ "${health}" = healthy ] || fail "healthy: the health check of the image says '${health}'"

docker stop --time "${STOP_SECONDS}" "${name}" >/dev/null
code="$(docker inspect --format '{{.State.ExitCode}}' "${name}")"
[ "${code}" != 137 ] || fail "stops: the app did not end on SIGTERM in ${STOP_SECONDS} s and was killed"
echo "app-image: user id ${user}, Node ${got}, HTTP ${status} on port ${PORT}, ${health}, ended on SIGTERM (exit ${code})"
