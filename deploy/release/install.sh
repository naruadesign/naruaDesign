#!/usr/bin/env bash
# Step 3 of a manual release. Run ON THE SERVER, as the deploy user, from inside the release folder:
#   cd ~/narua-production/releases/<version>
#   ./install.sh --gate        # site is behind the password (pre-launch)
#   ./install.sh --no-gate     # site is public (launched)
#
# Checks the files, loads the two images, starts the stack (the database migrations run first), waits
# until the API is healthy, and records the version. If anything fails the previous version keeps
# running or can be restored with ./rollback.sh.
#
# Expects the settings file ~/narua-production/prod.env (see docs/Production_Release.md, part 2).
set -euo pipefail

cd "$(dirname "$0")"
RELEASE_DIR="$PWD"
VERSION="$(cat VERSION)"
BASE="$(cd .. && cd .. && pwd)"          # ~/narua-production
PROJECT="${PROJECT:-narua-production}"
ENV_FILE="$BASE/prod.env"

case "${1:-}" in
  --gate)    GATE=true ;;
  --no-gate) GATE=false ;;
  *) echo "Usage: ./install.sh --gate | --no-gate" >&2; exit 2 ;;
esac

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE. Create it first (docs/Production_Release.md, part 2)." >&2; exit 1; }
if grep -q CHANGE_ME "$ENV_FILE"; then echo "$ENV_FILE still contains CHANGE_ME values." >&2; exit 1; fi
if [ "$(stat -c %a "$ENV_FILE")" != 600 ]; then chmod 600 "$ENV_FILE"; fi

echo "==> Checking files"
sha256sum -c SHA256SUMS --quiet

echo "==> Loading images"
gunzip -c api.tar.gz | docker load
gunzip -c web.tar.gz | docker load

FILES=(-f "$RELEASE_DIR/docker-compose.prod.yml" -f "$RELEASE_DIR/docker-compose.production.yml")
if [ "$GATE" = true ]; then FILES+=(-f "$RELEASE_DIR/docker-compose.staging.yml"); fi
export API_IMAGE="narua-api:${VERSION}" WEB_IMAGE="narua-web:${VERSION}" ENV_FILE
COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${FILES[@]}")

# Remember what ran before, for rollback.
PREVIOUS=""
[ -f "$BASE/current" ] && PREVIOUS="$(cat "$BASE/current")"

echo "==> Starting ${VERSION} (gate: ${GATE})"
"${COMPOSE[@]}" up -d --no-build --remove-orphans

echo "==> Waiting for the API to be healthy (up to 3 minutes)"
for i in $(seq 1 36); do
  STATE="$("${COMPOSE[@]}" ps api --format '{{.Health}}' 2>/dev/null || true)"
  [ "$STATE" = healthy ] && break
  sleep 5
done
if [ "$STATE" != healthy ]; then
  echo "The API did not become healthy. Look at the logs:" >&2
  echo "  docker compose -p $PROJECT logs --tail 100 migrate api" >&2
  [ -n "$PREVIOUS" ] && echo "To go back: cd ../$PREVIOUS && ./install.sh --$([ "$GATE" = true ] && echo gate || echo no-gate)" >&2
  exit 1
fi

[ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$VERSION" ] && echo "$PREVIOUS" > "$BASE/previous"
echo "$VERSION" > "$BASE/current"
echo "$GATE" > "$BASE/gate"

# Keep the three newest releases (by date); remove older folders and their images.
cd "$BASE/releases"
for OLD in $(ls -1t | tail -n +4); do
  echo "==> Removing old release $OLD"
  docker image rm "narua-api:$OLD" "narua-web:$OLD" >/dev/null 2>&1 || true
  rm -rf "$OLD"
done
docker image prune -f >/dev/null

echo
"${COMPOSE[@]}" ps -a --format 'table {{.Service}}\t{{.State}}\t{{.Health}}'
echo
echo "Version ${VERSION} is running."
