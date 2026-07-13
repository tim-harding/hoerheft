#!/usr/bin/env bash
# Polls the project's rolling "latest" GitHub Release for a new hoerheft
# image tarball and redeploys via docker compose when one is found. Meant to
# run from cron on the Hetzner host, from the repo checkout (so
# docker-compose.prod.yml and .env are alongside it).
#
# Usage: scripts/deploy-watch.sh
# Crontab: */5 * * * * /opt/hoerheft/scripts/deploy-watch.sh >> /var/log/hoerheft-deploy.log 2>&1

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

REPO="tim-harding/hoerheft"
RELEASE_TAG="latest"
ASSET="hoerheft-image.tar.gz"
CHECKSUM_ASSET="${ASSET}.sha256"
BASE_URL="https://github.com/${REPO}/releases/download/${RELEASE_TAG}"

COMPOSE_FILE="docker-compose.prod.yml"
LOCK_FILE="/tmp/hoerheft-deploy.lock"
STATE_FILE="$(pwd)/.deploy-state/deployed.sha256"

log() { printf '%s [hoerheft-deploy] %s\n' "$(date -u +%FT%TZ)" "$*"; }

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "another run is already in progress, skipping"
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  log "docker not found on PATH"
  exit 1
fi

mkdir -p "$(dirname "$STATE_FILE")"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if ! curl -fsSL "$BASE_URL/$CHECKSUM_ASSET" -o "$TMP_DIR/$CHECKSUM_ASSET"; then
  log "could not fetch checksum from the release — skipping this run"
  exit 1
fi

remote_sha="$(awk '{print $1}' "$TMP_DIR/$CHECKSUM_ASSET")"
local_sha="$(cat "$STATE_FILE" 2>/dev/null || echo none)"

if [ "$remote_sha" = "$local_sha" ]; then
  log "no update (already running $remote_sha)"
  exit 0
fi

log "new image available ($local_sha -> $remote_sha) — downloading"

if ! curl -fsSL "$BASE_URL/$ASSET" -o "$TMP_DIR/$ASSET"; then
  log "download failed — leaving current deployment running"
  exit 1
fi

downloaded_sha="$(sha256sum "$TMP_DIR/$ASSET" | awk '{print $1}')"
if [ "$downloaded_sha" != "$remote_sha" ]; then
  log "checksum mismatch after download (got $downloaded_sha, expected $remote_sha) — aborting"
  exit 1
fi

log "checksum verified, loading image"
docker load -i "$TMP_DIR/$ASSET"

docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

echo "$remote_sha" > "$STATE_FILE"
docker image prune -f >/dev/null 2>&1 || true

log "redeploy complete, now running $remote_sha"
