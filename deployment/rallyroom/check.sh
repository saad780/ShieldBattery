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
guest_status=$(curl --silent --show-error --connect-timeout 4 --max-time 12 \
  --cacert "$instance/tls/cert.pem" -o /dev/null -w '%{http_code}' \
  "$gateway/gql" -H 'Content-Type: application/json' --data '{"query":"{ __typename }"}')
if [[ "$guest_status" != "401" ]]; then
  echo "Unexpected status for guest GraphQL request ($guest_status)." >&2
  exit 1
fi
echo "The server reported the expected protocol and rejected anonymous GraphQL access."
if curl --silent --fail --connect-timeout 4 --max-time 12 "$gateway/config" >/dev/null; then
  echo "The system trust store accepts this certificate."
else
  echo "Private certificate required. Verify the server .der file on each desktop before connecting." >&2
  exit 2
fi
