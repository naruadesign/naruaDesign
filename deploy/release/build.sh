#!/usr/bin/env bash
# Step 1 of a manual release. Run on YOUR computer, from anywhere inside the repo:
#   npm run release:build                          # version from package.json
#   npm run release:build -- 1.4.0                 # semantic version
#   npm run release:build -- 1.4.0 "login fix"     # semantic version + name
#
# The release folder (and the Docker image tag) is naruaDesign-<UTC date>-<UTC time>-<semver>[-<name>],
# e.g. release/naruaDesign-20261023-1015-1.4.0-login-fix. The git commit is written to the COMMIT file.
#
# Runs the checks, builds the API and web Docker images for the server's CPU, and writes one folder
#   release/<version>/   (git-ignored)
# holding everything the server needs: the two images, the compose files, the helper scripts and
# checksums. Nothing is pushed anywhere and nothing is uploaded. Next: npm run release:upload.
#
# Optional environment variables:
#   VITE_TURNSTILE_SITE_KEY  public Cloudflare Turnstile key of the production widget (baked into the web
#                            build). Or put it in deploy/release.env (see deploy/release.env.example).
#   PLATFORM                 CPU of the server: linux/amd64 (default; Hetzner Intel/AMD) or linux/arm64
#   SKIP_CHECK=1             skip "npm run check" (only if you just ran it)
set -euo pipefail

cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"

if [ -f deploy/release.env ]; then set -a; . deploy/release.env; set +a; fi
PLATFORM="${PLATFORM:-linux/amd64}"
: "${VITE_TURNSTILE_SITE_KEY:?Set VITE_TURNSTILE_SITE_KEY (export it, or copy deploy/release.env.example to deploy/release.env)}"

command -v docker >/dev/null || { echo "Docker is not installed or not running." >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is not running. Start Docker Desktop and try again." >&2; exit 1; }

# A release should come from committed code, so you can always find out what is running.
SHA="$(git rev-parse --short=10 HEAD)"
if [ -n "$(git status --porcelain)" ]; then
  echo "WARNING: you have uncommitted changes. They WILL be in this release, but COMMIT will say -dirty."
  SHA="${SHA}-dirty"
fi
SEMVER="${1:-$(node -p "require('./package.json').version")}"
NAME="${2:-}"
SEMVER="${SEMVER#v}"
[[ "$SEMVER" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$ ]] \
  || { echo "'$SEMVER' is not a semantic version (MAJOR.MINOR.PATCH, e.g. 1.4.0 or 1.4.0-rc.1)." >&2; exit 1; }
SLUG="$(printf '%s' "$NAME" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-40)"
# naruaDesign-<UTC date>-<UTC time>-<semver>[-<name>]  e.g. naruaDesign-20261023-1015-1.0.0-login-fix
VERSION="naruaDesign-$(date -u +%Y%m%d-%H%M)-${SEMVER}${SLUG:+-$SLUG}"
[ ! -e "release/${VERSION}" ] || { echo "release/${VERSION} already exists. Commit your changes or change the version/name." >&2; exit 1; }
OUT="release/${VERSION}"
echo "==> Building release ${VERSION} for ${PLATFORM}"

if [ "${SKIP_CHECK:-}" != 1 ]; then
  echo "==> Lint, types, tests, build (npm run check)"
  npm run check
fi

echo "==> API image"
docker buildx build --platform "$PLATFORM" -f deploy/Dockerfile --target api \
  -t "narua-api:${VERSION}" --load .
echo "==> Web image"
docker buildx build --platform "$PLATFORM" -f deploy/Dockerfile --target web \
  --build-arg "VITE_TURNSTILE_SITE_KEY=${VITE_TURNSTILE_SITE_KEY}" \
  -t "narua-web:${VERSION}" --load .

mkdir -p "$OUT"
echo "==> Saving images (this takes a minute)"
docker save "narua-api:${VERSION}" | gzip > "$OUT/api.tar.gz"
docker save "narua-web:${VERSION}" | gzip > "$OUT/web.tar.gz"

cp deploy/docker-compose.prod.yml deploy/docker-compose.production.yml deploy/docker-compose.staging.yml \
   deploy/staging-gate.caddy deploy/www-redirect.caddy deploy/backup.sh \
   deploy/release/install.sh deploy/release/rollback.sh "$OUT/"
chmod +x "$OUT/install.sh" "$OUT/rollback.sh" "$OUT/backup.sh"
echo "$VERSION" > "$OUT/VERSION"
echo "$SHA" > "$OUT/COMMIT"
( cd "$OUT" && shasum -a 256 api.tar.gz web.tar.gz *.yml *.caddy *.sh VERSION COMMIT > SHA256SUMS )

echo
echo "Release ready: $OUT ($(du -sh "$OUT" | cut -f1))"
echo "Next:  npm run release:upload"
