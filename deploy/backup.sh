#!/usr/bin/env bash
# Backs up one Narua stack: the database (pg_dump) and the uploaded files, into DEST, and removes
# backups older than KEEP_DAYS. Run on the server, from cron (see docs/PRODUCTION.md).
#
#   ./backup.sh [project] [destination folder]
#   ./backup.sh narua-production ~/backups
#
# Optional: BACKUP_REMOTE=user@host:path copies the new files off the server (e.g. a Hetzner Storage Box).
# Restore: see docs/PRODUCTION.md ("Restoring a backup").
set -euo pipefail

PROJECT="${1:-narua-production}"
DEST="${2:-$HOME/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if ! docker inspect "${PROJECT}-postgres-1" >/dev/null 2>&1; then
  echo "No container '${PROJECT}-postgres-1': nothing to back up." >&2
  echo "First release? The stack does not exist yet: skip the backup and run ./install.sh." >&2
  echo "Otherwise find the project name with: docker ps -a --format '{{.Names}}'  (it is the part before -postgres-1)" >&2
  exit 1
fi

mkdir -p "$DEST"
chmod 700 "$DEST"

DB="$DEST/db-$STAMP.sql.gz"
FILES="$DEST/uploads-$STAMP.tar.gz"

# Database: a plain SQL dump that can be replayed into an empty database.
docker exec "${PROJECT}-postgres-1" pg_dump -U narua -d narua --clean --if-exists --no-owner | gzip > "$DB"
gzip -t "$DB"
[ "$(stat -c %s "$DB" 2>/dev/null || stat -f %z "$DB")" -gt 200 ] || { echo "Database dump looks empty: $DB" >&2; exit 1; }

# Uploaded attachments and images (a Docker volume), read-only.
docker run --rm -v "${PROJECT}_uploads:/data:ro" -v "$DEST":/backup alpine \
  tar czf "/backup/uploads-$STAMP.tar.gz" -C /data .
gzip -t "$FILES"
chmod 600 "$DB" "$FILES"

# Old backups go (the newest KEEP_DAYS days stay).
find "$DEST" -maxdepth 1 \( -name 'db-*.sql.gz' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

if [ -n "${BACKUP_REMOTE:-}" ]; then
  rsync -a "$DB" "$FILES" "$BACKUP_REMOTE"
fi

echo "Backup done: $DB ($(du -h "$DB" | cut -f1)), $FILES ($(du -h "$FILES" | cut -f1))"
