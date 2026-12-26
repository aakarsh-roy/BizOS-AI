#!/bin/sh
# Create .env with random secrets. Never overwrites an existing file.
set -e
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env already exists. Nothing was changed."; exit 0; fi
secret() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
sed -e "s|^JWT_SECRET_KEY=.*|JWT_SECRET_KEY=$(secret)|" -e "s|^MONGO_PASSWORD=.*|MONGO_PASSWORD=$(secret)|" .env.example > .env
chmod 600 .env
echo "Created .env. Open it to set your address, brand and keys."
