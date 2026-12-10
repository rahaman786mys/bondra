import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider, type BuiltTx } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint, LoanDeskContract } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { launchSettings, ProtocolSettings } from "./settings.js";
import { LoanDesk } from "./loan.js";

// End-to-end integration test against a real local devnet (Yaci DevKit):
// launch Settings, fund the loan pool, open a loan, repay it, and verify
// pause blocks new lending. Gated so it runs ONLY when a devnet is
// available and the on-chain blueprint has been built. Otherwise it skips,
// so `just test` stays green with no devnet. The full CIP-113 bond flow is
// proven by the contracts-library e2e suite (deployCore + applyBond); here
// we exercise Bondra's own desk + settings surface.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Bondra desk on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint — build the on-chain component first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Yaci's faucet intermittently answers 500 "Topup failed" — retry like the
 * library's devnet tooling does. Without this, CI flakes on the first top-up.
 */
async function topup(provider: YaciProvider, address: string, ada: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await provider.addressTopup(address, ada);
      return;
    } catch (err) {
      if (attempt >= 6) throw err;
      console.warn(`[it] topup ${ada} failed (attempt ${attempt}); retrying`);
      await wait(1500 * attempt);
    }
  }
}

async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 60, ms = 1000): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

(canRun ? describe : describe.skip)("Bondra desk on a Yaci devnet", () => {
  it("funds the pool, opens a loan, and repays it", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();

    console.log("[it] wallet", address);
    await topup(provider, address, "10");
    await topup(provider, address, "10000");
    await topup(provider, address, "10000");
    await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 1, 120, 2000);
    console.log("[it] funded");

    const network = await resolveNetwork(
      { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: words },
      provider,
    );
    const settingsInput = { provider, wallet, network };

    console.log("[it] launching settings");
    const launch = await launchSettings({ ...settingsInput, applyDelay: 0 });
    await waitForTx(provider, await signAndSubmit(launch.built));
    const settings = new ProtocolSettings({ ...settingsInput, deployment: launch.deployment });
    expect((await settings.read()).loanTermSteps).toBe(4);
    console.log("[it] settings live");

    const interval = 10_000;
    const desk = new LoanDeskContract({ provider, network, wallet, settings: settings.ref, interval });
    const loan = new LoanDesk({ provider, network, wallet, desk, interval });

    // Fund the pool with 100 ADA.
    console.log("[it] funding pool");
    await waitForTx(provider, await signAndSubmit(await loan.fundPool(100_000_000n)));
    expect(await loan.poolBalance()).toBeGreaterThanOrEqual(100_000_000n);

    // Open a loan: 2 ADA collateral, 1 ADA principal (50% LTV max).
    // Capture the seed the builder will spend (first payer UTxO).
    const { TxBuilder } = await import("@meshsdk/core");
    const { utxos } = await new TxBuilder({ network, provider }).readPayer(wallet);
    const seed = utxos[0]!;
    const { loanTokenName } = await import("./loan.js");
    const tokenHex = loanTokenName("loan1");
    const noteScript = desk.noteCbor(tokenHex, { txHash: seed.txHash, outputIndex: seed.outputIndex }, loan.scripts.deskHash);
    const { resolveScriptHash } = await import("@meshsdk/core");
    const notePolicyId = resolveScriptHash(noteScript, "V3");

    console.log("[it] opening loan");
    const state = await settings.read();
    const open = await loan.openLoan({
      tokenName: "loan1",
      collateral: 2_000_000n,
      principal: 1_000_000n,
      seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
      settings: state,
    });
    await waitForTx(provider, await signAndSubmit(open));
    const unit = notePolicyId + tokenHex;
    expect(await loan.noteUtxoAt(address, unit)).toBeDefined();

    const escrow = await loan.escrowForUnit(unit);
    expect(escrow).toBeDefined();

    console.log("[it] loan open confirmed; repaying");
    // Repay immediately (0 steps elapsed -> debt == principal).
    const repay = await loan.repayLoan({
      escrowUtxo: escrow!.utxo,
      datum: escrow!.datum,
      noteScript,
      notePolicyId,
    });
    await waitForTx(provider, await signAndSubmit(repay));

    // Pool is back to its funded balance (principal round-tripped).
    const balance = await loan.poolBalance();
    expect(balance).toBeGreaterThanOrEqual(100_000_000n);
    expect(await loan.escrowForUnit(unit)).toBeUndefined();
  }, 1_800_000);

  it("blocks new lending while paused", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    console.log("[it] wallet", address);
    await topup(provider, address, "10");
    await topup(provider, address, "10000");
    await topup(provider, address, "10000");
    await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 1, 120, 2000);
    console.log("[it] funded");

    const network = await resolveNetwork(
      { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: words },
      provider,
    );
    const settingsInput = { provider, wallet, network };
    const launch = await launchSettings({ ...settingsInput, applyDelay: 0, paused: true });
    await waitForTx(provider, await signAndSubmit(launch.built));
    const settings = new ProtocolSettings({ ...settingsInput, deployment: launch.deployment });

    const interval = 10_000;
    const desk = new LoanDeskContract({ provider, network, wallet, settings: settings.ref, interval });
    const loan = new LoanDesk({ provider, network, wallet, desk, interval });
    await waitForTx(provider, await signAndSubmit(await loan.fundPool(100_000_000n)));

    const { TxBuilder } = await import("@meshsdk/core");
    const { utxos } = await new TxBuilder({ network, provider }).readPayer(wallet);
    const seed = utxos[0]!;
    await expect(
      loan.openLoan({
        tokenName: "loanX",
        collateral: 2_000_000n,
        principal: 1_000_000n,
        seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
        settings: await settings.read(),
      }),
    ).rejects.toThrow();
  }, 1_800_000);
});
