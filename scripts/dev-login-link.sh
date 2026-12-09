#!/usr/bin/env bash
# Local development only: prints a one-time sign-in link for the seeded emulator admin.
# Usage: scripts/dev-login-link.sh [email]   (default admin@test.it)
# Open the link in the browser; if asked for the email, type the same address.
set -euo pipefail
EMAIL="${1:-admin@test.it}"
AUTH="http://127.0.0.1:9099"
PROJECT="demo-mcp-local"
SITE="${SITE_URL:-http://localhost:3000}"

if ! curl -fs --max-time 3 "$AUTH/" >/dev/null 2>&1; then
  echo "Auth emulator not reachable at $AUTH. Start the stack first (scripts/dev-local.sh --seed)." >&2
  exit 1
fi

curl -fs -X POST "$AUTH/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=demo-api-key" \
  -H 'Content-Type: application/json' \
  -d "{\"requestType\":\"EMAIL_SIGNIN\",\"email\":\"$EMAIL\",\"continueUrl\":\"$SITE/login/verify\"}" >/dev/null

curl -fs "$AUTH/emulator/v1/projects/$PROJECT/oobCodes" | python3 -c '
import sys, json
email = sys.argv[1]
codes = [c for c in json.load(sys.stdin).get("oobCodes", []) if c.get("requestType") == "EMAIL_SIGNIN" and c.get("email") == email]
if not codes:
    sys.exit("No sign-in link was created.")
print(codes[-1]["oobLink"])
' "$EMAIL"
