#!/bin/sh
# Replace the current data with a backup: ./scripts/restore.sh backups/FILE.gz
set -e
cd "$(dirname "$0")/.."
[ -f "$1" ] || { echo "Usage: ./scripts/restore.sh backups/FILE.gz"; exit 1; }
printf "This replaces ALL current data with %s. Type yes to continue: " "$1"
read -r answer
[ "$answer" = yes ] || { echo "Nothing was changed."; exit 1; }
docker compose stop api
docker compose exec -T db sh -c 'exec mongorestore --quiet --archive --gzip --drop -u bizos -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsExclude "admin.*"' < "$1"
docker compose start api
echo "Restored $1"
