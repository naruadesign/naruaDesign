#!/usr/bin/env bash
# Run ON THE SERVER, from inside any release folder, to go back to the previous release:
#   cd ~/narua-production/releases/<any version>
#   ./rollback.sh                 # back to the version that ran before the current one
#   ./rollback.sh <version>       # a specific version still in ~/narua-production/releases
#
# Reuses that release's install.sh (so images are re-checked and re-loaded) with the same gate setting.
# Database migrations only move forward: if the bad release changed the database, restore the backup you
# took before it (docs/Production_Release.md, "Restore a backup").
set -euo pipefail

cd "$(dirname "$0")/.."                  # ~/narua-production/releases
BASE="$(cd .. && pwd)"
TARGET="${1:-$(cat "$BASE/previous" 2>/dev/null || true)}"
[ -n "$TARGET" ] && [ -d "$TARGET" ] || { echo "No previous release to go back to. Available:" >&2; ls -1 >&2; exit 1; }
GATE="$(cat "$BASE/gate" 2>/dev/null || echo true)"

echo "==> Rolling back to $TARGET (gate: $GATE)"
cd "$TARGET"
if [ "$GATE" = true ]; then ./install.sh --gate; else ./install.sh --no-gate; fi
