#!/usr/bin/env bash
# Step 2 of a manual release. Run on YOUR computer:
#   npm run release:upload                 # uploads the newest folder in release/
#   npm run release:upload -- naruaDesign-20261023-1015-1.4.0   # a specific version
#
# Copies release/<version>/ to the server over SSH into ~/narua-production/releases/<version>/.
# It does not start anything; the next step is running install.sh on the server.
#
#   NARUA_SERVER   SSH target (default deploy@5.78.220.73)
#   NARUA_DIR      folder on the server (default narua-production, relative to the login home)
set -euo pipefail

cd "$(dirname "$0")/../.."
SERVER="${NARUA_SERVER:-deploy@5.78.220.73}"
DIR="${NARUA_DIR:-narua-production}"

VERSION="${1:-$(ls -1t release 2>/dev/null | head -n 1)}"
[ -n "$VERSION" ] && [ -f "release/$VERSION/SHA256SUMS" ] || { echo "No finished release found. Run: npm run release:build" >&2; exit 1; }

echo "==> Uploading ${VERSION} to ${SERVER}:${DIR}/releases/${VERSION}/"
ssh "$SERVER" "mkdir -p '$DIR/releases'"
if command -v rsync >/dev/null; then
  rsync -av --partial --progress "release/$VERSION/" "$SERVER:$DIR/releases/$VERSION/"
else
  ssh "$SERVER" "mkdir -p '$DIR/releases/$VERSION'"
  scp -r "release/$VERSION/." "$SERVER:$DIR/releases/$VERSION/"
fi

echo
echo "Uploaded. Now deploy it on the server:"
echo "  ssh $SERVER"
echo "  cd $DIR/releases/$VERSION && ./install.sh --gate      # pre-launch (password in front of the site)"
echo "  cd $DIR/releases/$VERSION && ./install.sh --no-gate   # live to everyone"
