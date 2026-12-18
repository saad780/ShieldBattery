#!/usr/bin/env bash
# Build all application images locally on the server, including the migration tool.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 022
chmod 755 deployment/appserver/db/init-scripts
chmod 644 deployment/appserver/db/init-scripts/*.sh
checkout=$(mktemp -d)
trap 'rm -rf "$checkout"' EXIT
git init -q "$checkout"
git -C "$checkout" fetch --depth=1 https://github.com/ShieldBattery/rally-point2.git 39d4af51dd602c98b7abcadf89c27cf3206b80dd
git -C "$checkout" checkout --detach FETCH_HEAD
for service in coordinator relay; do
  docker build -f "$checkout/$service/Dockerfile" -t "rallyroom/$service:local" "$checkout"
done
docker build -t rallyroom/graphql:local server-rs
docker build -t rallyroom/sqlx:local -f Dockerfile.base .
docker build -t rallyroom/web:local --build-arg SQLX_IMAGE=rallyroom/sqlx:local .
