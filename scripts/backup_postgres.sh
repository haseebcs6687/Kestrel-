#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="compose.yaml"
SERVICE="postgres"
OUTPUT_DIR="${HOME}/kestrel-backups"
DATABASE=""

while getopts ":f:s:o:d:" opt; do
  case "$opt" in
    f) COMPOSE_FILE="$OPTARG" ;;
    s) SERVICE="$OPTARG" ;;
    o) OUTPUT_DIR="$OPTARG" ;;
    d) DATABASE="$OPTARG" ;;
    *)
      echo "Usage: $0 [-f compose_file] [-s service] [-o output_dir] [-d database]" >&2
      exit 2
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
mkdir -p "$OUTPUT_DIR"
RESOLVED_OUT="$(cd "$OUTPUT_DIR" && pwd)"

case "$RESOLVED_OUT" in
  "$REPO_ROOT"|"$REPO_ROOT"/*)
    echo "Refusing to write PostgreSQL backups inside the git repository: $RESOLVED_OUT" >&2
    exit 2
    ;;
esac

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LABEL="${DATABASE:-default}"
SAFE_LABEL="$(printf '%s' "$LABEL" | tr -c 'A-Za-z0-9_-' '_')"
DUMP_PATH="${RESOLVED_OUT}/kestrel_${SAFE_LABEL}_${TIMESTAMP}.dump"
TMP_PATH="${DUMP_PATH}.tmp"

cleanup() {
  rm -f "$TMP_PATH"
}
trap cleanup EXIT

if [ -n "$DATABASE" ]; then
  if ! printf '%s' "$DATABASE" | grep -Eq '^[A-Za-z0-9_-]+$'; then
    echo "Invalid database identifier: $DATABASE" >&2
    exit 2
  fi
  docker compose -f "$COMPOSE_FILE" exec -T -e KESTREL_DUMP_DB="$DATABASE" "$SERVICE" \
    sh -c 'pg_dump -U "$POSTGRES_USER" -d "$KESTREL_DUMP_DB" --format=custom --no-owner --no-privileges' \
    > "$TMP_PATH"
else
  docker compose -f "$COMPOSE_FILE" exec -T "$SERVICE" \
    sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
    > "$TMP_PATH"
fi

if [ ! -s "$TMP_PATH" ]; then
  echo "Backup file is empty: $TMP_PATH" >&2
  exit 1
fi

mv "$TMP_PATH" "$DUMP_PATH"
BYTES="$(wc -c < "$DUMP_PATH" | tr -d ' ')"
echo "Backup written: ${DUMP_PATH} (${BYTES} bytes)"
