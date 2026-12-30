#!/usr/bin/env bash
# Run a private Algorand network in dev mode (a block per transaction) with the
# same endpoints as AlgoKit LocalNet: algod :4001, kmd :4002, token aaaa…
# Stays in the foreground. Pass "reset" to throw the chain away and start again.
set -euo pipefail

HOME_DIR="$HOME/${LOCALNET_HOME:-frontier-localnet}"
ALGOD_PORT="${LOCALNET_ALGOD_PORT:-4001}"
KMD_PORT="${LOCALNET_KMD_PORT:-4002}"
BIN="$HOME_DIR/bin"
NET="$HOME_DIR/net"
TOKEN="$(printf 'a%.0s' $(seq 1 64))"

[ -x "$BIN/algod" ] || { echo "Algorand node not installed; run ops/localnet/install.sh" >&2; exit 1; }

# Only one node per instance: stop a previous one before touching its files.
if [ -d "$NET/node" ]; then
  "$BIN/goal" node stop -d "$NET/node" >/dev/null 2>&1 || true
  "$BIN/goal" kmd stop -d "$NET/node" >/dev/null 2>&1 || true
fi
[ "${1:-}" = "reset" ] && rm -rf "$NET"

if [ ! -d "$NET/node" ]; then
  cat > "$HOME_DIR/template.json" <<'JSON'
{
  "Genesis": {
    "NetworkName": "frontierlocal",
    "FirstPartKeyRound": 0,
    "LastPartKeyRound": 3000,
    "DevMode": true,
    "Wallets": [{ "Name": "Dispenser", "Stake": 100, "Online": true }]
  },
  "Nodes": [{ "Name": "node", "Wallets": [{ "Name": "Dispenser", "ParticipationOnly": false }] }]
}
JSON
  "$BIN/goal" network create -n frontierlocal -t "$HOME_DIR/template.json" -r "$NET" >/dev/null
fi

DATA="$NET/node"
KMD_DIR="$(find "$DATA" -maxdepth 1 -type d -name 'kmd-*' | head -1)"
[ -n "$KMD_DIR" ] || KMD_DIR="$DATA/kmd-v0.5"
mkdir -p "$KMD_DIR"
chmod 700 "$KMD_DIR"
# "goal network create" leaves a temporary kmd running on a random port.
"$BIN/goal" kmd stop -d "$DATA" >/dev/null 2>&1 || true

cat > "$DATA/config.json" <<JSON
{ "EndpointAddress": "0.0.0.0:$ALGOD_PORT", "EnableDeveloperAPI": true }
JSON
printf '%s' "$TOKEN" > "$DATA/algod.token"
printf '%s' "$TOKEN" > "$DATA/algod.admin.token"
cat > "$KMD_DIR/kmd_config.json" <<JSON
{ "address": "0.0.0.0:$KMD_PORT", "allowed_origins": ["*"] }
JSON
printf '%s' "$TOKEN" > "$KMD_DIR/kmd.token"
chmod 600 "$KMD_DIR/kmd.token"

"$BIN/kmd" -d "$KMD_DIR" -t 0 >"$HOME_DIR/kmd.log" 2>&1 &
KMD_PID=$!
trap 'kill "$KMD_PID" 2>/dev/null || true' EXIT
echo "localnet starting"
"$BIN/algod" -d "$DATA"
