#!/bin/sh
# Save the whole database (conversations, settings and uploaded files) to backups/. Keeps the newest 14.
set -e
cd "$(dirname "$0")/.."
mkdir -p backups && chmod 700 backups
name="backups/bizos-$(date -u +%Y%m%d-%H%M%S).gz"
docker compose exec -T db sh -c 'exec mongodump --quiet --archive --gzip -u bizos -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' > "$name.part"
mv "$name.part" "$name"
ls -1t backups/bizos-*.gz | tail -n +15 | xargs -r rm --
echo "Saved $name ($(du -h "$name" | cut -f1))"
