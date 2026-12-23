#!/usr/bin/env bash
# Installs regctl and cosign into <dest-dir>. The versions are here, and SHA256SUMS holds the
# sha256 of each file. A file that does not match is never made executable.
#
# Usage: install.sh <dest-dir>. Exit 0: both are installed. 2: not (nothing was built or pushed).
set -euo pipefail
REGCTL_VERSION=v0.11.6
COSIGN_VERSION=v3.0.6

dest="${1:?usage: install.sh <dest-dir>}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
case "${RUNNER_ARCH:-$(uname -m)}" in
  X64|x86_64) arch=amd64 ;;
  ARM64|aarch64) arch=arm64 ;;
  *) echo "::error title=app-image install::No pinned regctl and cosign for this CPU (SHA256SUMS has linux amd64 and arm64)." >&2; exit 2 ;;
esac

work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${dest}"
fetch() { # $1 = tool, $2 = URL of its release folder
  local name="$1-linux-${arch}"
  if ! curl -fsSL --retry 3 --retry-all-errors --connect-timeout 20 --max-time 300 -o "${work}/${name}" "$2/${name}"; then
    echo "::error title=app-image install::The download of $2/${name} failed." >&2; exit 2
  fi
  if ! (cd "${work}" && grep -E "^[0-9a-f]{64}  ${name}$" "${here}/SHA256SUMS" | sha256sum -c --status -); then
    echo "::error title=app-image install::${name} does not match its sha256 in SHA256SUMS. It was not installed." >&2; exit 2
  fi
  install -m 0755 "${work}/${name}" "${dest}/$1"
}
fetch regctl "https://github.com/regclient/regclient/releases/download/${REGCTL_VERSION}"
fetch cosign "https://github.com/sigstore/cosign/releases/download/${COSIGN_VERSION}"
