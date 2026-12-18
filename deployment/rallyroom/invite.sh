#!/usr/bin/env bash
# Create one invitation valid for 24 hours. Share it privately with a single player.
set -euo pipefail
instance=${1:?"Supply the private instance directory"}
code=$(node --input-type=module -e '
import { randomInt } from "node:crypto"
const alphabet = "BCDFGHJKLMNPQRTWXY3469"
const group = () => Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join("")
console.log(group() + "-" + group())')
docker compose --env-file "$instance/private.env" -f "$(dirname "$0")/compose.yml" exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U shieldbattery -d rallyroom -Atq -v code="$code" <<'SQL'
INSERT INTO user_signup_codes(code, expires_at, max_uses)
VALUES (:'code',now() + interval '1 day',1)
RETURNING code;
SQL
