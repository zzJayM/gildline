#!/usr/bin/env bash
set -euo pipefail

if [ "${GILDLINE_SANDBOX:-}" != "1" ]; then
  if ! command -v unshare >/dev/null || ! command -v chroot >/dev/null || ! command -v prlimit >/dev/null; then
    echo "Build isolation tools are not available on this host." >&2
    exit 78
  fi
  NET_ARGS=(--net)
  if [ "${3:-0}" = "1" ]; then
    NET_ARGS=()
  fi
  exec unshare --user --map-root-user --mount --pid --fork --ipc --uts --kill-child --propagation private "${NET_ARGS[@]}" \
    env GILDLINE_SANDBOX=1 "$0" "$@"
fi

WORKDIR=${1:?workdir required}
TIMEOUT=${2:?timeout required}
ALLOW_NETWORK=${3:-0}
shift 3

ROOT=$(mktemp -d)
cleanup() {
  local status=$?
  umount -l "$ROOT/work" >/dev/null 2>&1 || true
  umount -l "$ROOT/dev/null" >/dev/null 2>&1 || true
  umount -l "$ROOT/dev/zero" >/dev/null 2>&1 || true
  umount -l "$ROOT/dev/urandom" >/dev/null 2>&1 || true
  umount -l "$ROOT/dev" >/dev/null 2>&1 || true
  umount -l "$ROOT/tmp" >/dev/null 2>&1 || true
  umount -l "$ROOT/proc" >/dev/null 2>&1 || true
  umount -l "$ROOT/usr" >/dev/null 2>&1 || true
  umount -l "$ROOT/lib" >/dev/null 2>&1 || true
  umount -l "$ROOT/lib64" >/dev/null 2>&1 || true
  umount -l "$ROOT/bin" >/dev/null 2>&1 || true
  umount -l "$ROOT/sbin" >/dev/null 2>&1 || true
  rm -rf "$ROOT" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

mount --make-rprivate / >/dev/null 2>&1 || true

mkdir -p "$ROOT"/{usr,lib,lib64,bin,sbin,proc,dev,tmp,work,etc}
mount --bind /usr "$ROOT/usr"
mount -o remount,ro,bind "$ROOT/usr"
mount --bind /lib "$ROOT/lib"
mount -o remount,ro,bind "$ROOT/lib"
if [ -d /lib64 ]; then
  mount --bind /lib64 "$ROOT/lib64"
  mount -o remount,ro,bind "$ROOT/lib64"
fi
mount --bind /bin "$ROOT/bin"
mount -o remount,ro,bind "$ROOT/bin"
if [ -d /sbin ]; then
  mount --bind /sbin "$ROOT/sbin"
  mount -o remount,ro,bind "$ROOT/sbin"
fi
mount -t proc proc "$ROOT/proc"
mount -t tmpfs -o size=64m,mode=1777 tmpfs "$ROOT/tmp"
mount -t tmpfs -o size=1m,mode=755 tmpfs "$ROOT/dev"
touch "$ROOT/dev/null" "$ROOT/dev/zero" "$ROOT/dev/urandom"
mount --bind /dev/null "$ROOT/dev/null"
mount --bind /dev/zero "$ROOT/dev/zero"
mount --bind /dev/urandom "$ROOT/dev/urandom"
mount --bind "$WORKDIR" "$ROOT/work"

if [ ! -w "$ROOT/dev/null" ]; then
  echo "Sandbox device files are not usable." >&2
  exit 78
fi

if [ "$ALLOW_NETWORK" = "1" ] && [ -f /etc/resolv.conf ]; then
  cp /etc/resolv.conf "$ROOT/etc/resolv.conf"
fi

STEPS=${*:-true}
set +e
timeout --signal=KILL "$TIMEOUT" \
  chroot "$ROOT" /usr/bin/prlimit --as=1073741824 --nofile=256 --nproc=64 \
  /usr/bin/env -i PATH=/usr/bin:/bin HOME=/work TMPDIR=/tmp \
  /bin/bash -lc 'cd /work && exec /bin/bash -lc "$0"' "$STEPS"
status=$?
set -e
exit "$status"
