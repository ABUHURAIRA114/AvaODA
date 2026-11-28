#!/usr/bin/env bash
# local-up.sh
# Starts two Hardhat nodes (host 31337:8545, destination 31338:8546),
# deploys SodaSigner + VaultDemo, funds operational wallets, writes deployments.
set -euo pipefail
export HARDHAT_DISABLE_TELEMETRY_PROMPT=true

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
NODE_BIN="${NODE_BIN:-node}"
NPX_BIN="${NPX_BIN:-npx}"
PIDS_FILE="$ROOT_DIR/.local-pids"

cleanup() {
  if [ -f "$PIDS_FILE" ]; then
    echo "[local-up] Cleaning up old nodes..."
    while IFS= read -r pid; do
      kill "$pid" 2>/dev/null || true
    done < "$PIDS_FILE"
    rm -f "$PIDS_FILE"
  fi
}

cleanup

rm -f "$ROOT_DIR/signer/state.local.json" "$ROOT_DIR/relayer/state.local.json"

echo "[local-up] Starting host Hardhat node (chainId 31337, port 8545)..."
cd "$ROOT_DIR/contracts"
$NPX_BIN hardhat node --hostname 127.0.0.1 --port 8545 > >(sed -E '/Private Key:/d') 2>&1 &
HOST_PID=$!
echo "$HOST_PID" > "$PIDS_FILE"

echo "[local-up] Starting destination Hardhat node (chainId 31338, port 8546)..."
LOCAL_CHAIN_ID=31338 $NPX_BIN hardhat node --hostname 127.0.0.1 --port 8546 > >(sed -E '/Private Key:/d') 2>&1 &
DEST_PID=$!
echo "$DEST_PID" >> "$PIDS_FILE"

echo "[local-up] Waiting for nodes to be ready..."
sleep 4

# Generate a local group key and derive wallets from Hardhat's default accounts
# Account #0 = deployer, #1 = signer gas, #2 = sponsor, #3+ = demo users
cd "$ROOT_DIR"

echo "[local-up] Generating local group key and deploying..."
$NPX_BIN tsx scripts/local-deploy.ts

echo "[local-up] =============================================="
echo "[local-up] Local nodes running:"
echo "  Host:        http://127.0.0.1:8545 (chainId 31337)"
echo "  Destination: http://127.0.0.1:8546 (chainId 31338)"
echo "  PIDs:        $HOST_PID, $DEST_PID"
echo "  Stop:        kill \$(cat .local-pids)"
echo "[local-up] =============================================="

wait
