/**
 * Preprod proof: derive the deployed identities, open a loan, repay it.
 *
 *   cd off-chain && npx tsx scripts/preprod-proof.ts
 *
 * Needs CARDANO_NETWORK=preprod, KOIOS_URL, MNEMONIC (off-chain/.env.local)
 * and a funded wallet + funded pool (settings-init / fund-pool).
 */
import {
  createBondraServicesFromEnv,
  loadDeployment,
  loadEnv,
  waitForTx,
  type BondraEnv,
} from "../src/node.js";
import { loanTokenName } from "../src/loan.js";
import { chainTime } from "../src/settings.js";

const envResult = loadEnv();
if (!envResult.ok) throw new Error(`Missing config: ${envResult.missing.join(", ")}`);
const env: BondraEnv = envResult.env;
const deployment = loadDeployment();
if (!deployment) throw new Error("settings.json missing — run settings-init first.");

const { wallet, provider, settings, loan } = await createBondraServicesFromEnv({ env, deployment });
const address = await wallet.getChangeAddress();

const ref = settings.ref;
const desk = loan.scripts;
console.log("=== deployed identities (preprod) ===");
console.log(`network:          ${env.network}`);
console.log(`settings policy:  ${ref.policyId}`);
console.log(`settings address: ${ref.address}`);
console.log(`desk hash:        ${desk.deskHash}`);
console.log(`desk address:     ${desk.deskAddress}`);
console.log(`interval:         ${loan.interval} ms`);

const state = await settings.read();
console.log(`settings:         paused=${state.paused} interest=${state.interestBpsPerStep}bps/step ltv=${state.maxLtvBps}bps term=${state.loanTermSteps}`);
console.log(`pool:             ${await loan.poolBalance()} lovelace`);

// Note policy: parameterised per loan by the seed UTxO. Derive with the same
// seed the builder will spend (first payer UTxO), then open + repay.
const tokenName = "loan-pre1";
const tokenHex = loanTokenName(tokenName);
const { utxos } = await loan.desk.txBuilder.readPayer(wallet);
const seed = utxos[0];
if (!seed) throw new Error("wallet has no UTxOs");
const note = loan.desk.getNoteScripts(tokenHex, { txHash: seed.txHash, outputIndex: seed.outputIndex });
console.log("");
console.log("=== loan note (example instance, one-shot per loan) ===");
console.log(`token name:       ${tokenHex} (${tokenName})`);
console.log(`note policy id:   ${note.notePolicyId}`);
console.log(`unit:             ${note.unit}`);

console.log("");
console.log("=== opening a loan (150 ADA collateral / 50 ADA principal) ===");
const open = await loan.openLoan({
  tokenName,
  collateral: 150_000_000n,
  principal: 50_000_000n,
  seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
  settings: await settings.read(),
});
await open.sign();
await open.submit();
await waitForTx(provider, open.txHash, address);
console.log(`open tx:          ${open.txHash}`);

const escrow = await loan.escrowForUnit(note.unit);
if (!escrow) throw new Error("escrow not found after open (indexer lag?)");
console.log(`escrow:           ${escrow.utxo.input.txHash}#${escrow.utxo.input.outputIndex}`);

console.log("");
console.log("=== repaying the loan ===");
const now = await chainTime(provider);
const repay = await loan.repayLoan({
  escrowUtxo: escrow.utxo,
  datum: escrow.datum,
  noteScript: note.noteScript,
  notePolicyId: note.notePolicyId,
});
await repay.sign();
await repay.submit();
await waitForTx(provider, repay.txHash, address);
console.log(`repay tx:         ${repay.txHash}`);
console.log(`pool after:       ${await loan.poolBalance()} lovelace`);
console.log(`now:              ${new Date(now).toISOString()}`);
