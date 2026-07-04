#!/usr/bin/env bash
set -euo pipefail

# Push Monarch session cookies from .env.local to Fly.io.
#
# 1. Log into https://app.monarch.com
# 2. DevTools → Application → Cookies → copy session_id and csrftoken
# 3. Update MONARCH_SESSION_ID and MONARCH_CSRF_TOKEN in .env.local
# 4. Run: npm run fly:refresh-cookies

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/.env.local"

if [[ -f "$ROOT/fly.toml" ]]; then
  APP="$(grep -E '^app\s*=' "$ROOT/fly.toml" | sed -E 's/^app\s*=\s*"([^"]+)".*/\1/')"
else
  APP="${FLY_APP:-ryan-monarch-mcp}"
fi

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

if [[ -z "${MONARCH_SESSION_ID:-}" || -z "${MONARCH_CSRF_TOKEN:-}" ]]; then
  echo "Missing Monarch cookies. Set these in .env.local:" >&2
  echo "  MONARCH_SESSION_ID" >&2
  echo "  MONARCH_CSRF_TOKEN" >&2
  exit 1
fi

export PATH="${FLYCTL_INSTALL:-$HOME/.fly}/bin:$PATH"

if ! command -v fly >/dev/null 2>&1 && ! command -v flyctl >/dev/null 2>&1; then
  echo "Fly CLI not found. Install: curl -L https://fly.io/install.sh | sh" >&2
  exit 1
fi

FLY="${FLY_CMD:-$(command -v fly || command -v flyctl)}"

echo "Updating Monarch cookies on Fly app: $APP"

"$FLY" secrets set \
  MONARCH_SESSION_ID="$MONARCH_SESSION_ID" \
  MONARCH_CSRF_TOKEN="$MONARCH_CSRF_TOKEN" \
  -a "$APP"

echo "Done. Cookies refreshed on https://${APP}.fly.dev"
