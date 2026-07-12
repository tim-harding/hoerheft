#!/usr/bin/env bash
# Polls ghcr.io for a newer hoerheft image and redeploys via docker compose
# when one is found. Meant to run from cron on the Hetzner host, from the
# repo checkout (so docker-compose.prod.yml and .env are alongside it).
#
# Usage: scripts/deploy-watch.sh
# Crontab: */5 * * * * /opt/hoerheft/scripts/deploy-watch.sh >> /var/log/hoerheft-deploy.log 2>&1

set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

COMPOSE_FILE="docker-compose.prod.yml"
LOCK_FILE="/tmp/hoerheft-deploy.lock"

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

IMAGE="$(docker compose -f "$COMPOSE_FILE" config --images | head -n1)"
if [ -z "$IMAGE" ]; then
  log "could not resolve image from $COMPOSE_FILE"
  exit 1
fi

before_id="$(docker image inspect "$IMAGE" --format '{{.Id}}' 2>/dev/null || echo none)"

if ! docker compose -f "$COMPOSE_FILE" pull --quiet; then
  log "pull failed — leaving current deployment running"
  exit 1
fi

after_id="$(docker image inspect "$IMAGE" --format '{{.Id}}' 2>/dev/null || echo none)"

if [ "$before_id" = "$after_id" ]; then
  log "no update ($IMAGE unchanged)"
  exit 0
fi

log "new image for $IMAGE ($before_id -> $after_id) — redeploying"
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

# Clean up now-dangling old image layers; ignore failures (e.g. still in use).
docker image prune -f >/dev/null 2>&1 || true

log "redeploy complete, now running $after_id"
