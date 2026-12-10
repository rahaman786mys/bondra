# Preprod deployment for the hackathon, keylessly.
#
# Waits until the throwaway preprod wallet in off-chain/.env.local is funded,
# then launches the Settings instance, prints the parameterised addresses
# (loan desk + settings + example note policy), funds the loan pool, and writes
# the browser deployment (ui/public/deployment.json) used by `just frontend`.
#
# Everything public: the mnemonic stays in off-chain/.env.local (gitignored).
# Run from the repo root:  bash scripts/preprod-deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/off-chain"

export CARDANO_NETWORK=preprod
export KOIOS_URL="${KOIOS_URL:-https://preprod.koios.rest/api/v1}"
MNEMONIC="$(grep -E '^MNEMONIC=' .env.local | head -1 | cut -d= -f2-)"
if [ -z "$MNEMONIC" ]; then
  echo "✗ no MNEMONIC in off-chain/.env.local"
  exit 1
fi
export MNEMONIC

echo "Deriving the preprod funding address …"
ADDRESS="$(node --input-type=module -e "
import { MeshWallet } from '@meshsdk/core';
const words = process.env.MNEMONIC.split(' ');
const w = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words } });
await w.init();
const a = await w.getChangeAddress();
process.stdout.write(a);
")"
echo "address: $ADDRESS"

balance_lovelace() {
  curl -s --max-time 25 "https://preprod.koios.rest/api/v1/address_utxos" \
    -H "Content-Type: application/json" \
    -d "{\"_addresses\":[\"$ADDRESS\"]}" |
    node -e "
let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  try {
    const rows = JSON.parse(raw);
    const total = rows.reduce((acc, u) => acc + Number(u.value ?? 0), 0);
    process.stdout.write(String(total));
  } catch {
    process.stdout.write('0');
  }
});
"
}

echo "Waiting for at least 50 ADA at the address (polling every 15 s) …"
while :; do
  BALANCE="$(balance_lovelace)"
  if [ "${BALANCE:-0}" -ge 50000000 ]; then
    echo "funded: $BALANCE lovelace"
    break
  fi
  sleep 15
done

echo ""
echo "=== settings-init (launch the Settings instance on preprod) ==="
npx tsx src/cli.ts settings-init 0

echo ""
echo "=== status (desk + note-policy identities) ==="
npx tsx src/cli.ts status

echo ""
BALANCE="$(balance_lovelace)"
if [ "${BALANCE:-0}" -ge 150000000 ]; then
  echo "=== fund-pool 100 ADA ==="
  npx tsx src/cli.ts fund-pool 100
else
  echo "· balance $BALANCE lovelace: skipping pool funding (needs 150 ADA)"
fi

echo ""
echo "=== browser deployment (ui/public/deployment.json) ==="
cd "$ROOT/ui"
KOIOS_URL="$KOIOS_URL" node scripts/preprod-config.mjs
npm run --silent build

echo ""
echo "=== PREPRED DEPLOYMENT COMPLETE ==="
echo "Settings: $(cd "$ROOT/off-chain" && cat settings.json)"
echo "Serving:  just frontend"
