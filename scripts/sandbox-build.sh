#!/usr/bin/env bash
set -euo pipefail

if [ "${GILDLINE_SANDBOX:-}" != "1" ]; then
  if ! command -v unshare >/dev/null || ! command -v pivot_root >/dev/null || ! command -v prlimit >/dev/null || ! command -v setpriv >/dev/null; then
    echo "Build isolation tools are not available on this host." >&2
    exit 78
  fi
  # Builds stay off the host network. The third argument is kept for callers and is ignored.
  root=$(mktemp -d)
  status=0
  unshare --user --map-root-user --mount --pid --fork --ipc --uts --net --kill-child --propagation private \
    env GILDLINE_SANDBOX=1 GILDLINE_SANDBOX_ROOT="$root" "$0" "$@" || status=$?
  rm -rf "$root"
  exit "$status"
fi

WORKDIR=${1:?workdir required}
TIMEOUT=${2:?timeout required}
shift 3
ROOT=${GILDLINE_SANDBOX_ROOT:?sandbox root required}

bind_ro() {
  mount --bind "$1" "$2"
  mount -o remount,ro,nosuid,nodev,bind "$2"
}

mount --make-rprivate /
mount -t tmpfs -o size=8m,mode=755 tmpfs "$ROOT"
mkdir -p "$ROOT"/{usr,lib,lib64,bin,sbin,proc,dev,tmp,work,etc,old-root}
bind_ro /usr "$ROOT/usr"
bind_ro /bin "$ROOT/bin"
bind_ro /lib "$ROOT/lib"
if [ -d /lib64 ]; then bind_ro /lib64 "$ROOT/lib64"; fi
if [ -d /sbin ]; then bind_ro /sbin "$ROOT/sbin"; fi
mount -t tmpfs -o size=64m,mode=1777,nosuid,nodev tmpfs "$ROOT/tmp"
mount -t tmpfs -o size=1m,mode=755,nosuid tmpfs "$ROOT/dev"
touch "$ROOT/dev/null" "$ROOT/dev/zero" "$ROOT/dev/urandom"
mount --bind /dev/null "$ROOT/dev/null"
mount --bind /dev/zero "$ROOT/dev/zero"
mount --bind /dev/urandom "$ROOT/dev/urandom"
mount --bind "$WORKDIR" "$ROOT/work"

if [ ! -w "$ROOT/dev/null" ]; then
  echo "Sandbox device files are not usable." >&2
  exit 78
fi

# Replace the host filesystem before any saved command runs.
cd "$ROOT"
pivot_root . old-root
cd /
mount -t proc proc /proc
umount -l /old-root

STEPS=${*:-true}
exec timeout --signal=KILL "$TIMEOUT" \
  prlimit --as=1073741824 --nofile=256 --nproc=64 \
  setpriv --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all \
  /usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin HOME=/work TMPDIR=/tmp \
  /bin/bash -lc 'cd /work && exec /bin/bash -lc "$0"' "$STEPS"
