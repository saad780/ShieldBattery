#!/usr/bin/env bash
set -euo pipefail
instance=${1:?"Supply the private instance directory"}
address=$(sed -n 's/^RR_ADDRESS=//p' "$instance/private.env")
gateway="https://$address"
check_gateway() {
  curl --fail --silent --connect-timeout 4 --max-time 12 --cacert "$instance/tls/cert.pem" "$@"
}
check_gateway "$gateway/config" | node -e '
const info=JSON.parse(require("fs").readFileSync(0))
if (info.rallyRoomProtocol !== 1) process.exit(1)'
check_gateway "$gateway/gql" -H 'Content-Type: application/json' --data '{"query":"{ __typename }"}' | node -e '
const reply=JSON.parse(require("fs").readFileSync(0))
if (reply.data?.__typename !== "Query") process.exit(1)'
echo "Configuration and GraphQL responded with the expected protocol."
if curl --silent --fail --connect-timeout 4 --max-time 12 "$gateway/config" >/dev/null; then
  echo "The system trust store accepts this certificate."
else
  echo "Private certificate required. Verify the server .der file on each desktop before connecting." >&2
  exit 2
fi
