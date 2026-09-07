#!/usr/bin/env bash
set -euo pipefail

# Rotate the Monarch auth secret on Fly when the MCP starts returning
# "Authentication failed. Please login again."
#
# What it does (fully headless):
#   1. Authenticates flyctl non-interactively (token from ~/.fly/config.yml).
#   2. Mints a FRESH Monarch API token via email/password + TOTP MFA
#      (scripts/mint-monarch-token.mjs, reusing the server's own client).
#   3. Sets MONARCH_TOKEN on the Fly app and unsets the stale cookie secrets
#      (MONARCH_SESSION_ID / MONARCH_CSRF_TOKEN) so the token path is used.
#   4. Fly redeploys the app automatically on secret change.
#
# Prereq (one-time): add these to .env.local (gitignored):
#   MONARCH_EMAIL=...
#   MONARCH_PASSWORD=...
#   MONARCH_MFA_SECRET=...   # TOTP secret from Monarch Settings -> Security
#
# Run: npm run fly:rotate-token   (or: bash scripts/rotate-monarch-token.sh)

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/.env.local"

# --- flyctl on PATH ---
export PATH="${FLYCTL_INSTALL:-$HOME/.fly}/bin:$PATH"
if ! command -v fly >/dev/null 2>&1 && ! command -v flyctl >/dev/null 2>&1; then
  echo "Fly CLI not found. Install: curl -L https://fly.io/install.sh | sh" >&2
  exit 1
fi
FLY="${FLY_CMD:-$(command -v fly || command -v flyctl)}"

# --- flyctl auth (non-interactive): source token from config if not set ---
if [[ -z "${FLY_ACCESS_TOKEN:-}" && -f "$HOME/.fly/config.yml" ]]; then
  FLY_ACCESS_TOKEN="$(grep -E '^access_token:' "$HOME/.fly/config.yml" | sed -E 's/^access_token:[[:space:]]*//')"
  export FLY_ACCESS_TOKEN
fi
if [[ -z "${FLY_ACCESS_TOKEN:-}" ]]; then
  echo "No Fly access token. Run 'flyctl auth login' once, or export FLY_ACCESS_TOKEN." >&2
  exit 1
fi

# --- app name ---
if [[ -f "$ROOT/fly.toml" ]]; then
  APP="$(awk -F'"' '/^app[[:space:]]*=/{print $2; exit}' "$ROOT/fly.toml")"
fi
APP="${APP:-${FLY_APP:-ryan-monarch-mcp}}"

# --- load Monarch credentials ---
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi
if [[ -z "${MONARCH_EMAIL:-}" || -z "${MONARCH_PASSWORD:-}" ]]; then
  echo "Missing Monarch credentials. Add to .env.local:" >&2
  echo "  MONARCH_EMAIL, MONARCH_PASSWORD, MONARCH_MFA_SECRET" >&2
  exit 1
fi

# --- ensure the client is built ---
if [[ ! -f "$ROOT/dist/monarch-client.js" ]]; then
  echo "dist/ missing; building..." >&2
  (cd "$ROOT" && (pnpm run build || npm run build)) >&2
fi

# --- mint a fresh token ---
echo "Minting fresh Monarch token for $MONARCH_EMAIL ..."
TOKEN="$(cd "$ROOT" && MONARCH_EMAIL="$MONARCH_EMAIL" MONARCH_PASSWORD="$MONARCH_PASSWORD" MONARCH_MFA_SECRET="${MONARCH_MFA_SECRET:-}" node scripts/mint-monarch-token.mjs)"
if [[ -z "$TOKEN" ]]; then
  echo "Failed to mint a Monarch token." >&2
  exit 1
fi

# --- push to Fly (triggers redeploy) ---
echo "Setting MONARCH_TOKEN on Fly app: $APP"
"$FLY" secrets set MONARCH_TOKEN="$TOKEN" -a "$APP"
echo "Unsetting stale cookie secrets (if present) ..."
"$FLY" secrets unset MONARCH_SESSION_ID MONARCH_CSRF_TOKEN -a "$APP" 2>/dev/null || true

echo "Done. Rotated MONARCH_TOKEN on https://${APP}.fly.dev"
echo "Give the app ~15-30s to redeploy, then re-run the Monarch call."
