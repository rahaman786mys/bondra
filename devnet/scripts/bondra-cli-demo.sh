# Full Bondra CLI flow on an ephemeral Yaci devnet:
#   settings-init -> core-init -> bond-init -> deposit -> claim -> redeem
#   coupon -> graduate -> redeem principal -> ui-config
#
# Proves the CIP-113 bond path through Bondra's own CLI and builders (the
# library's e2e covers the same parts; this proves OUR wiring). Starts and
# always tears down the devnet itself. Run from the devnet directory:
#
#   bash scripts/bondra-cli-demo.sh
#
# The CLI writes its deployment files into a temporary directory for this run.
set -eu

API_URL="http://localhost:8080/api/v1/"
ADMIN_URL="http://localhost:10000"
YACI_PIDFILE="$HOME/.yaci-cli/yaci-cli.pid"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OFFCHAIN="$ROOT/off-chain"
LOG="$ROOT/devnet/.yaci-devnet.log"

if ! command -v yaci-devkit >/dev/null 2>&1; then
  echo "✗ yaci-devkit is not installed. Install it: npm install -g @bloxbean/yaci-devkit"
  exit 1
fi

DEVNET_PID=""
DEMO_DIR=""

any_alive() {
  for p in "$@"; do kill -0 "$p" 2>/dev/null && return 0; done
  return 1
}

process_tree() {
  ps -A -o pid= -o ppid= | awk -v root="$1" '
    { parent[$1] = $2 }
    END {
      keep[root] = 1
      do { n = 0; for (p in parent) if (!(p in keep) && (parent[p] in keep)) { keep[p] = 1; n++ } } while (n)
      for (p in keep) print p
    }'
}

stop_devnet() {
  [ -n "$DEVNET_PID" ] || return 0
  if kill -0 "-$DEVNET_PID" 2>/dev/null; then
    set -- "-$DEVNET_PID"
  else
    cli_pid=""
    if [ -f "$YACI_PIDFILE" ]; then
      cli_pid="$(cat "$YACI_PIDFILE")"
      ps -p "$cli_pid" -o comm= 2>/dev/null | grep -q yaci-cli || cli_pid=""
    fi
    # shellcheck disable=SC2046
    set -- $(process_tree "$DEVNET_PID") ${cli_pid:+$(process_tree "$cli_pid")}
  fi
  [ "$#" -gt 0 ] || return 0
  kill -TERM "$@" 2>/dev/null || true
  waited=0
  while any_alive "$@" && [ "$waited" -lt 15 ]; do
    sleep 1
    waited=$((waited + 1))
  done
  kill -KILL "$@" 2>/dev/null || true
  if [ -f "$YACI_PIDFILE" ] && ! kill -0 "$(cat "$YACI_PIDFILE")" 2>/dev/null; then
    rm -f "$YACI_PIDFILE"
  fi
}

teardown() {
  status=${1:-$?}
  trap - EXIT INT TERM
  if [ "$status" -ne 0 ]; then
    echo "Recent devnet log:"
    tail -n 60 "$LOG" 2>/dev/null || true
  fi
  if [ -n "$DEMO_DIR" ]; then
    rm -rf -- "$DEMO_DIR"
  fi
  echo "Tearing down the ephemeral devnet ..."
  stop_devnet
  exit "$status"
}
trap teardown EXIT
trap 'teardown 130' INT
trap 'teardown 143' TERM

DEMO_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bondra-cli-demo.XXXXXX")"
mkdir "$DEMO_DIR/off-chain"

echo "Starting ephemeral Yaci devnet (logs: $LOG) ..."
if command -v setsid >/dev/null 2>&1; then
  nohup setsid yaci-devkit up --enable-yaci-store >"$LOG" 2>&1 &
else
  set -m 2>/dev/null
  nohup yaci-devkit up --enable-yaci-store >"$LOG" 2>&1 &
  set +m
fi
DEVNET_PID=$!

echo "Waiting for the devnet node, indexer and faucet (up to 150s) ..."
node -e "
const url = '${API_URL}blocks/latest';
const adminUrl = '${ADMIN_URL}/local-cluster/api/admin/devnet/tip';
const faucetUrl = '${ADMIN_URL}/local-cluster/api/addresses/topup';
const probeAddress = 'addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t';
const deadline = Date.now() + 150000;
let firstHeight;
let chainReady = false;
const probe = async () => {
  try {
    if (!chainReady) {
      const [res, admin] = await Promise.all([
        fetch(url, { signal: AbortSignal.timeout(5000) }),
        fetch(adminUrl, { signal: AbortSignal.timeout(5000) }),
      ]);
      if (res.ok && admin.ok) {
        const block = await res.json();
        const { tips } = await admin.json();
        const tip = tips?.find((value) => value.nodeName === 'node-1');
        if (Number.isInteger(tip?.blockNumber) && tip.blockNumber >= 0 &&
            Number.isInteger(block.height) && block.height >= 0) {
          firstHeight ??= tip.blockNumber;
          chainReady = tip.blockNumber > firstHeight && block.height >= firstHeight;
        }
      }
    }
    if (chainReady) {
      const res = await fetch(faucetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: probeAddress, adaAmount: 2 }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.ok) process.exit(0);
    }
  } catch {}
  if (Date.now() > deadline) {
    console.error(chainReady ? 'timed out waiting for the devnet faucet' : 'timed out waiting for the devnet node and indexer');
    process.exit(1);
  }
  setTimeout(probe, 3000);
};
probe();
" || { echo "✗ Devnet did not become ready."; exit 1; }

# A throwaway wallet for the CLI (devnet only; never used on a public network).
export CARDANO_NETWORK=preview
export INDEXER_URL="$API_URL"
export YACI_ADMIN_URL="$ADMIN_URL"
# The CLI prefers Koios if a URL was exported by the caller.
export KOIOS_URL=""
export MNEMONIC="$(cd "$OFFCHAIN" && node --input-type=module -e "import { MeshWallet } from '@meshsdk/core'; console.log(MeshWallet.brew().join(' '));")"
if [ -z "$MNEMONIC" ]; then
  echo "✗ could not generate a throwaway mnemonic"
  exit 1
fi
echo "Wallet mnemonic generated (throwaway, devnet-only; not printed)."

# Keep the CLI's normal relative paths: settings.json, bondra.json and
# ../ui/public/deployment.json all resolve inside the temporary directory.
cd "$DEMO_DIR/off-chain"
run() {
  echo ""
  echo "=== bondra $* ==="
  "$OFFCHAIN/node_modules/.bin/tsx" "$OFFCHAIN/src/cli.ts" "$@"
}

run settings-init 0
run core-init
run bond-init
run deposit
run claim 1
run redeem-coupon 1040000
run graduate
run redeem-coupon 1000000
run ui-config
echo ""
echo "=== CLI bond flow finished ==="
