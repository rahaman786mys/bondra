import { getBundledValidators, hasBundledBlueprint } from "./contract.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";import {
  createBondraServicesFromEnv,
  createWalletFromEnv,
  DEFAULT_BOND_CONFIG,
  DEPLOYMENT_FILE,
  ensureBondStakesRegistered,
  type BondraEnv,
  loadBondraDeployment,
  loadDeployment,
  loadEnv,
  loadCoreDeployment,
  resolveNetwork,
  saveBondraDeployment,
  saveDeployment,
  topupOnDevnet,
  waitForTx,
  waitUntil,
  type BondraDeploymentFile,
} from "./node.js";
import { launchSettings } from "./settings.js";
import { deployCore, type Deployment as CoreDevDeployment } from "./cip113/deploy.js";
import { REACHABLE } from "./cip113/devnet.js";
import { applyBond, scriptHashOf, vaultAddress, type Bond, type RegistryNode } from "@contracts-library/meshjs";

// Runnable entry point for `just dev` / `npm start` and the Bondra commands.
// It submits real transactions when the blueprint is bundled and the
// required environment variables are present, and degrades to guidance
// otherwise. The blueprint is bundled from ../blueprint/plutus.json before
// this runs (the npm "pre" hooks call scripts/bundle-blueprint.mjs).
//
//   npm start                                   # status
//   npx tsx src/cli.ts settings-init [delayMs]  # launch Settings (default rates)
//   npx tsx src/cli.ts pause | unpause          # propose+apply pause flag
//   npx tsx src/cli.ts set-rates <bps> <ltv> <term>
//   npx tsx src/cli.ts core-init                # deploy CIP-113 core (devnet)
//   npx tsx src/cli.ts bond-init                # apply+register bond, create vault, fund pool
//   npx tsx src/cli.ts deposit                  # deposit principal -> certificate
//   npx tsx src/cli.ts claim <step>             # claim coupon step k
//   npx tsx src/cli.ts redeem-coupon <amount>   # burn coupon -> payout
//   npx tsx src/cli.ts graduate                 # retire cert, mint principal coupon
//   npx tsx src/cli.ts fund-pool <ada>          # lock ADA in the loan pool
//   npx tsx src/cli.ts open-loan <name> <collateralAda> <principalAda>
//   npx tsx src/cli.ts repay <name>             # repay open loan <name>
//   npx tsx src/cli.ts liquidate <name>         # liquidate after deadline
//   npx tsx src/cli.ts ui-config                # write ui/public/deployment.json

const ADA = 1_000_000n;

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log("Build the on-chain component first:  just -f ../on-chain/Justfile build");
    return;
  }
  const { loanDesk, loanNote } = getBundledValidators();
  console.log("Bundled on-chain blueprint:");
  console.log(`  loan_desk (spend): ${loanDesk.length} hex chars`);
  console.log(`  loan_note (mint):  ${loanNote.length} hex chars`);
  console.log("");

  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const deployment = loadDeployment();
  if (deployment === null) {
    console.log("Environment ready. No Settings instance yet; launch one with:");
    console.log("  npx tsx src/cli.ts settings-init");
    return;
  }
  const { settings, loan, bondClient } = await createBondraServicesFromEnv({
    env: env.env,
    deployment,
  });
  try {
    const state = await settings.read();
    console.log(
      `Settings: paused=${state.paused} interest=${state.interestBpsPerStep}bps/step ` +
        `maxLTV=${state.maxLtvBps}bps term=${state.loanTermSteps} steps`,
    );
    if (state.pending) {
      console.log(
        `  pending: paused=${state.pending.paused} (apply after ${new Date(state.pending.applyAfter).toISOString()})`,
      );
    }
    console.log(`Loan pool: ${(await loan.poolBalance()) / ADA} ADA`);
    console.log(`Desk: ${loan.scripts.deskAddress}`);
    if (bondClient) {
      console.log(`Bond: cipPolicy=${bondClient.bond.cipPolicy} vault=${await bondClient.vaultBalance()} lovelace`);
    } else {
      console.log("No bond yet: run `just core-init` then `just bond-init`.");
    }
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
  }
}

function requireEnv(): BondraEnv {
  if (!hasBundledBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv();
  if (!env.ok) throw new Error(`Missing required configuration: ${env.missing.join(", ")}. See .env.example.`);
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const deployment = loadDeployment();
  if (deployment === null) {
    throw new Error(`No Settings instance (${DEPLOYMENT_FILE} missing). Launch one first: npx tsx src/cli.ts settings-init`);
  }
  return createBondraServicesFromEnv({ env, deployment });
}

async function signSubmit(built: { sign(): Promise<unknown>; submit(): Promise<unknown>; txHash: string }, wait: (h: string) => Promise<void>) {
  await built.sign();
  await built.submit();
  await wait(built.txHash);
  return built.txHash;
}

async function settingsInit(applyDelay: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    applyDelay,
  });
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  saveDeployment(deployment);
  console.log("Settings launched (unpaused, default rates).");
  console.log(`  tx: ${txHash}`);
  console.log(`  saved to ${DEPLOYMENT_FILE}; the loan desk is bound to it.`);
}

async function setValue(patch: Partial<{ paused: boolean; interestBpsPerStep: number; maxLtvBps: number; loanTermSteps: number }>): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const state = await settings.read();
  const value = {
    paused: patch.paused ?? state.paused,
    interestBpsPerStep: patch.interestBpsPerStep ?? state.interestBpsPerStep,
    maxLtvBps: patch.maxLtvBps ?? state.maxLtvBps,
    loanTermSteps: patch.loanTermSteps ?? state.loanTermSteps,
  };
  const same = (a: typeof value, b: { paused: boolean; interestBpsPerStep: number; maxLtvBps: number; loanTermSteps: number }) =>
    a.paused === b.paused && a.interestBpsPerStep === b.interestBpsPerStep &&
    a.maxLtvBps === b.maxLtvBps && a.loanTermSteps === b.loanTermSteps;
  if (same(value, state) && state.pending === null) {
    console.log("Settings already match; nothing to do.");
    return;
  }
  let applyAfter: number;
  const pendingMatches = state.pending && same(value, state.pending);
  if (pendingMatches) {
    applyAfter = state.pending!.applyAfter;
    console.log("Change already proposed; applying it.");
  } else {
    const proposal = await settings.proposeSettings(value);
    const proposeTx = await signSubmit(proposal.built, (h) => waitForTx(provider, h, address));
    console.log(`Proposed: ${JSON.stringify(value)}`);
    console.log(`  tx: ${proposeTx}`);
    applyAfter = proposal.applyAfter;
  }
  console.log(`Waiting until ${new Date(applyAfter).toISOString()} to apply…`);
  await waitUntil(provider, applyAfter);
  const applyTx = await signSubmit(await settings.apply(), (h) => waitForTx(provider, h, address));
  console.log(`Applied. tx: ${applyTx}`);
}

/** Deploy the CIP-113 core on the local Yaci devnet (genesis txs). */
async function coreInit(): Promise<void> {
  if (!REACHABLE) throw new Error("No Yaci devnet reachable. Start one: just -f ../devnet/Justfile dev");
  const env = requireEnv();
  if (env.provider.kind !== "yaci") {
    throw new Error("core-init targets a local devnet only (INDEXER_URL must point at Yaci).");
  }
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  // Fund the genesis transactions from the devnet faucet: 4 one-shot refs,
  // the 15 ADA issuance-template lock, collateral and fees.
  for (let i = 0; i < 8; i++) {
    await topupOnDevnet(provider, address, "20000");
  }
  const { deserializeAddress, networkConfig, pubKeyAddress, serializeAddressObj } = await import("@meshsdk/core");
  const keyHash = deserializeAddress(address).pubKeyHash!;
  const networkId = (networkConfig(env.network).networkId === 1 ? 1 : 0) as 0 | 1;
  // The issuer is the SAME wallet the CLI signs with, so bond-init/register
  // can sign as the registry authority. (fundedAccount would brew a different
  // key and make the registry authority unspendable.)
  const payer = {
    wallet: wallet as never,
    address,
    keyHash,
    enterpriseAddress: serializeAddressObj(pubKeyAddress(keyHash), networkId),
  };
  const deployment: CoreDevDeployment = await deployCore(provider as never, payer);
  const file: BondraDeploymentFile = {
    coreConfig: deployment.config,
    bondConfig: { ...DEFAULT_BOND_CONFIG(payer.keyHash), issuerHash: payer.keyHash },
    vaultNftName: DEFAULT_BOND_CONFIG(payer.keyHash).vaultNftName,
    notes: {},
    registeredStakes: [],
  };
  saveBondraDeployment(file);
  console.log("CIP-113 core deployed. Saved to bondra.json.");
  console.log(`  paramsPolicy: ${deployment.core.paramsPolicy}`);
  console.log(`  registryNodeCs: ${deployment.core.registryNodeCs}`);
  console.log("Next: `just bond-init`.");
}

/** Look up a UTxO in a tx holding `unit` (or at the vault address). */
async function outputHolding(provider: Awaited<ReturnType<typeof connect>>["provider"], txHash: string, unit: string) {
  const outs = await provider.fetchUTxOs(txHash);
  const found = outs.find((u) => u.output.amount.some((a) => a.unit === unit));
  if (!found) throw new Error(`no output holding ${unit} in ${txHash}`);
  return found;
}

async function bondInit(): Promise<void> {
  const { bondClient, provider, wallet, bondraFile } = await connect();
  if (!bondClient || !bondraFile) throw new Error("No bondra.json. Run `just core-init` first.");
  const bond = bondClient.bond;
  const address = await wallet.getChangeAddress();

  // Register module stake credentials (publish consent), then insert the
  // registry node covering the origin (first insert).
  const { ensureBondStakesRegistered } = await import("./node.js");
  const { registerStakeCredential } = await import("./cip113/devnet.js");
  const payer = {
    wallet: wallet as never,
    address,
    keyHash: (await import("@meshsdk/core")).deserializeAddress(address).pubKeyHash!,
    enterpriseAddress: address,
  };
  void payer;
  // On a Yaci devnet prefer the devnet registrar; on public nets the caller
  // registers via wallet (legacy stake_registration). Try devnet first.
  const newly = await ensureBondStakesRegistered(bondraFile, bond, async (hash) => {
    try {
      await registerStakeCredential(provider as never, payer, hash);
    } catch {
      // fall back: public-net legacy registration via the wallet builder is
      // out of scope for the demo CLI; surface by rethrowing is worse than a
      // note. The e2e suite proves the script path end-to-end.
      console.log(`  (stake ${hash.slice(0, 12)}… registration skipped — devnet registrar unavailable)`);
    }
  });
  if (newly.length) console.log(`Registered ${newly.length} script stake credential(s).`);

  const coreDeployment = await loadCoreDeployment(provider, bondraFile);
  const origin = coreDeployment.refs.originNode;
  const { ORIGIN_NODE } = await import("./bond.js");
  const registerTx = await bondClient.register(origin, ORIGIN_NODE);
  const registerHash = await signSubmit(registerTx, (h) => waitForTx(provider, h, address));
  console.log(`Registry insert tx: ${registerHash}`);

  const vaultTx = await bondClient.createVault(5_000_000n);
  const vaultHash = await signSubmit(vaultTx, (h) => waitForTx(provider, h, address));
  console.log(`Vault created. tx: ${vaultHash}`);
  console.log(`  vault address: ${vaultAddress(bond)}`);
  saveBondraDeployment(bondraFile);
  console.log("Bond ready. Next: `just fund-pool 100` then `just deposit`.");
}

/** Find the registry node UTxO for this bond (origin until inserted). */
async function bondNode(provider: Awaited<ReturnType<typeof connect>>["provider"], bond: Bond) {
  const { scriptAddressOf } = await import("@contracts-library/meshjs");
  // The node NFT unit is registryNodeCs + cipPolicy at the node address.
  const file = loadBondraDeployment();
  if (!file) throw new Error("bondra.json missing");
  const core = (await loadCoreDeployment(provider, file)).core;
  const unit = core.registryNodeCs + bond.cipPolicy;
  const addr = scriptAddressOf(core.registryNodeCs, file.coreConfig.networkId);
  const found = (await provider.fetchAddressUTxOs(addr, unit))[0];
  if (!found) throw new Error("registry node for this bond not found — run `just bond-init`.");
  return found;
}

async function deposit(): Promise<void> {
  const { bondClient, provider, wallet } = await connect();
  if (!bondClient) throw new Error("No bond. Run `just bond-init` first.");
  const address = await wallet.getChangeAddress();
  const node = await bondNode(provider, bondClient.bond);
  const vault = await bondClient.vaultUtxo();
  if (!vault) throw new Error("Vault not found — run `just bond-init`.");
  const built = await bondClient.deposit(node, vault);
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Deposit done. tx: ${txHash}`);
}

async function claim(step: number): Promise<void> {
  const { bondClient, provider, wallet } = await connect();
  if (!bondClient) throw new Error("No bond. Run `just bond-init` first.");
  const address = await wallet.getChangeAddress();
  const { deserializeAddress, deserializeDatum } = await import("@meshsdk/core");
  const stakeHash = deserializeAddress(address).pubKeyHash!;
  const plb = bondClient.plbFor(stakeHash);
  const certs = (await provider.fetchAddressUTxOs(plb)).filter((u) =>
    u.output.amount.some((a) => a.unit.startsWith(bondClient.bond.cipPolicy)),
  );
  const cert = certs[0];
  if (!cert) throw new Error("No certificate at your PLB address.");
  const json = deserializeDatum<{ fields?: { int?: number | bigint; bytes?: string; constructor?: number; fields?: { bytes?: string }[] }[] }>(cert.output.plutusData!);
  const [startF, commitF, cntF] = json.fields ?? [];
  const start = Number(startF?.int);
  const commit =
    commitF?.constructor === 0
      ? ({ kind: "key", hash: ((commitF as unknown as { fields?: { bytes?: string }[] }).fields?.[0]?.bytes ?? "") } as const)
      : null;
  const datum = { start, commit, cntPolicy: cntF?.bytes ?? bondClient.bond.cntPolicy };
  const node = await bondNode(provider, bondClient.bond);
  const built = await bondClient.claim(node, cert, step, datum as never, address, stakeHash);
  const { waitUntil } = await import("./node.js");
  await waitUntil(provider, datum.start + step * bondClient.bond.config.interval);
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Coupon claimed (step ${step}). tx: ${txHash}`);
}

async function redeemCoupon(amount: number): Promise<void> {
  const { bondClient, provider, wallet } = await connect();
  if (!bondClient) throw new Error("No bond. Run `just bond-init` first.");
  const address = await wallet.getChangeAddress();
  const { couponName } = await import("@contracts-library/meshjs");
  const unit = bondClient.bond.cntPolicy + couponName(amount);
  const coupons = await provider.fetchAddressUTxOs(address, unit);
  const vault = await bondClient.vaultUtxo();
  if (!vault || coupons.length === 0) throw new Error(`No coupon ${amount} / vault to redeem against.`);
  const built = await bondClient.redeem(vault, coupons, [{ address, amount: BigInt(amount) }]);
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Coupon redeemed. tx: ${txHash}`);
}

async function graduate(): Promise<void> {
  const { bondClient, provider, wallet } = await connect();
  if (!bondClient) throw new Error("No bond. Run `just bond-init` first.");
  const address = await wallet.getChangeAddress();
  const { deserializeAddress, deserializeDatum } = await import("@meshsdk/core");
  const stakeHash = deserializeAddress(address).pubKeyHash!;
  const plb = bondClient.plbFor(stakeHash);
  const certs = (await provider.fetchAddressUTxOs(plb)).filter((u) =>
    u.output.amount.some((a) => a.unit.startsWith(bondClient.bond.cipPolicy)),
  );
  const cert = certs[certs.length - 1];
  if (!cert) throw new Error("No certificate at your PLB address.");
  const { stepOfName } = await import("@contracts-library/meshjs");
  const unit = cert.output.amount.find((a) => a.unit.startsWith(bondClient.bond.cipPolicy))!.unit;
  const step = stepOfName(unit.slice(bondClient.bond.cipPolicy.length)) ?? 0;
  const json = deserializeDatum<{ fields?: { int?: number | bigint }[] }>(cert.output.plutusData!);
  const start = Number(json.fields?.[0]?.int ?? 0);
  const node = await bondNode(provider, bondClient.bond);
  const built = await bondClient.graduate(node, cert, step, address, stakeHash, { start });
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Graduated to principal coupon. tx: ${txHash}`);
}

async function fundPool(ada: string): Promise<void> {
  const { loan, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const built = await loan.fundPool(BigInt(ada) * ADA);
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Pool funded. tx: ${txHash}`);
}

async function openLoanCmd(name: string, collateralAda: string, principalAda: string): Promise<void> {
  const { loan, provider, wallet, bondraFile, settings, network } = await connect();
  const state = await settings.read();
  if (state.paused) throw new Error("Protocol is paused.");
  const address = await wallet.getChangeAddress();
  // Derive the note policy from the exact seed UTxO the builder will spend;
  // openLoan takes that same out-ref and fails if it is gone.
  const { TxBuilder, resolveScriptHash } = await import("@meshsdk/core");
  const builder = new TxBuilder({ network, provider });
  const { utxos } = await builder.readPayer(wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs found in wallet");
  const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const { loanTokenName } = await import("./loan.js");
  const tokenHex = loanTokenName(name);
  const { deskHash } = loan.scripts;
  const noteScript = loan.desk.noteCbor(tokenHex, seedRef, deskHash);
  const notePolicyId = resolveScriptHash(noteScript, "V3");
  const built = await loan.openLoan({
    tokenName: name,
    collateral: BigInt(collateralAda) * ADA,
    principal: BigInt(principalAda) * ADA,
    seed: seedRef,
    settings: state,
  });
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  if (bondraFile) {
    // Key by the full asset unit: two loans can share a label, never a unit.
    bondraFile.notes[notePolicyId + tokenHex] = {
      noteScript,
      notePolicyId,
      unit: notePolicyId + tokenHex,
    };
    saveBondraDeployment(bondraFile);
    console.log("Note scripts recorded in bondra.json.");
  } else {
    console.warn(
      "bondra.json is missing: the note parameterisation was not recorded. " +
        "Closing this loan later needs the seed UTxO printed by the open transaction.",
    );
  }
  console.log(`Loan opened. tx: ${txHash}`);
  console.log(`Close it with: repay ${name} | liquidate ${name}`);
}

/**
 * Write the browser-safe deployment the UI reads at /deployment.json: the
 * network + provider, the Settings instance the desk is bound to, and the
 * bond's coupon terms for display. Never writes the mnemonic or any key.
 */
async function uiConfig(): Promise<void> {
  const env = requireEnv();
  const deployment = loadDeployment();
  if (deployment === null) {
    throw new Error(`No Settings instance (${DEPLOYMENT_FILE} missing). Launch one first: npx tsx src/cli.ts settings-init`);
  }
  const bondraFile = loadBondraDeployment();
  // Never write a key or a keyed URL into the public deployment file. Both
  // providers are reached through same-origin proxies served by `just
  // frontend`; the Blockfrost key is injected into the proxy request
  // server-side from the environment.
  const provider =
    env.provider.kind === "yaci"
      ? { kind: "yaci", url: env.provider.url, adminUrl: env.provider.adminUrl }
      : env.provider.kind === "koios"
        ? { kind: "koios", url: "/koios" }
        : { kind: "blockfrost", baseUrl: "/blockfrost" };
  const config = {
    network: env.provider.kind === "yaci" ? "devnet" : env.network,
    provider,
    settings: deployment,
    interval: bondraFile?.bondConfig.interval ?? 10_000,
    ...(bondraFile
      ? {
          bond: {
            principal: bondraFile.bondConfig.principal,
            coupons: bondraFile.bondConfig.amounts,
          },
        }
      : {}),
  };
  const target = "../ui/public/deployment.json";
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(config, null, 2)}\n`);
  console.log(`Wrote ${target}. The UI switches to live mode when it is served.`);
  console.log("No secrets are written: the deployment names only public chain data.");
  console.log("Serve it with `just frontend` so the /koios and /blockfrost proxies are available.");
}

async function closeLoanCmd(name: string, action: "Repay" | "Liquidate"): Promise<void> {
  const { loan, provider, wallet, bondraFile } = await connect();
  if (!bondraFile) throw new Error("bondra.json missing");
  const { loanTokenName } = await import("./loan.js");
  // Find the escrow by token name, then bind it to the note record by its
  // full asset unit — the label alone is ambiguous if a name was reused.
  const { deskAddress } = loan.scripts;
  const { decodeDeskDatum } = await import("./contract.js");
  const tokenHex = loanTokenName(name);
  const utxos = await provider.fetchAddressUTxOs(deskAddress);
  const matches = utxos
    .map((utxo) => ({
      utxo,
      datum: utxo.output.plutusData ? decodeDeskDatum(utxo.output.plutusData) : null,
    }))
    .filter((m) => m.datum?.tokenName === tokenHex);
  if (matches.length === 0) throw new Error(`No open escrow named ${name}.`);

  const recorded = (unit: string) =>
    bondraFile.notes[unit] ?? Object.values(bondraFile.notes).find((n) => n.unit === unit);
  const withNote = matches.filter((m) => recorded(m.datum!.notePolicy + m.datum!.tokenName));
  if (withNote.length > 1) {
    throw new Error(
      `Multiple open escrows named "${name}" match recorded notes; ` +
        "close them from the web UI, which selects by unit.",
    );
  }
  const chosen = withNote[0] ?? matches[0];
  const datum = chosen.datum!;
  const note = recorded(datum.notePolicy + datum.tokenName);
  if (!note) {
    throw new Error(
      `Note scripts for loan "${name}" were not recorded at open time. ` +
        "Open loans from this CLI record them automatically in bondra.json; " +
        "loans opened elsewhere must be closed from the web UI with the open tx seed.",
    );
  }
  const escrow = chosen.utxo;
  const address = await wallet.getChangeAddress();
  const built = action === "Repay"
    ? await loan.repayLoan({ escrowUtxo: escrow, datum, noteScript: note.noteScript, notePolicyId: note.notePolicyId })
    : await loan.liquidateLoan({ escrowUtxo: escrow, datum, noteScript: note.noteScript, notePolicyId: note.notePolicyId });
  const txHash = await signSubmit(built, (h) => waitForTx(provider, h, address));
  console.log(`Loan ${action === "Repay" ? "repaid" : "liquidated"}. tx: ${txHash}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      await printStatus();
      break;
    case "settings-init": {
      const delay = Number(args[0] ?? "0");
      if (!Number.isSafeInteger(delay) || delay < 0) throw new Error("usage: settings-init [applyDelayMs]");
      await settingsInit(delay);
      break;
    }
    case "pause":
      await setValue({ paused: true });
      break;
    case "unpause":
      await setValue({ paused: false });
      break;
    case "set-rates":
      if (args.length < 3) throw new Error("usage: set-rates <interestBpsPerStep> <maxLtvBps> <loanTermSteps>");
      await setValue({
        interestBpsPerStep: Number(args[0]),
        maxLtvBps: Number(args[1]),
        loanTermSteps: Number(args[2]),
      });
      break;
    case "core-init":
      await coreInit();
      break;
    case "bond-init":
      await bondInit();
      break;
    case "deposit":
      await deposit();
      break;
    case "claim":
      if (args.length < 1) throw new Error("usage: claim <step>");
      await claim(Number(args[0]));
      break;
    case "redeem-coupon":
      if (args.length < 1) throw new Error("usage: redeem-coupon <amountLovelace>");
      await redeemCoupon(Number(args[0]));
      break;
    case "graduate":
      await graduate();
      break;
    case "fund-pool":
      if (args.length < 1) throw new Error("usage: fund-pool <ada>");
      await fundPool(args[0]!);
      break;
    case "open-loan":
      if (args.length < 3) throw new Error("usage: open-loan <name> <collateralAda> <principalAda>");
      await openLoanCmd(args[0]!, args[1]!, args[2]!);
      break;
    case "repay":
      if (args.length < 1) throw new Error("usage: repay <name>");
      await closeLoanCmd(args[0]!, "Repay");
      break;
    case "liquidate":
      if (args.length < 1) throw new Error("usage: liquidate <name>");
      await closeLoanCmd(args[0]!, "Liquidate");
      break;
    case "ui-config":
      await uiConfig();
      break;
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | settings-init | pause | unpause | set-rates | core-init | bond-init | deposit | claim | redeem-coupon | graduate | fund-pool | open-loan | repay | liquidate | ui-config`,
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
