import { describe, expect, it, vi } from "vitest";
import { mConStr0, mConStr1, serializeData, type UTxO } from "@meshsdk/core";

import {
  decodeDeskDatum,
  getBundledValidators,
  hasBundledBlueprint,
  LoanDeskContract,
  loanEscrowDatumData,
  poolDatumData,
  type BondraProvider,
  type SettingsRef,
} from "./contract.js";
import { LoanDesk } from "./loan.js";
import { settingsRefFor } from "./settings.js";

const bundled = hasBundledBlueprint();

const SEED_UTXO = {
  txHash: "0000000000000000000000000000000000000000000000000000000000000000",
  outputIndex: 0,
};

const ESCROW_DATUM = {
  borrower: "22".repeat(28),
  tokenName: "6c6f616e31",
  notePolicy: "33".repeat(28),
  principal: 1_000_000n,
  collateral: 2_000_000n,
  openedAt: 1_700_000_000_000,
  rateBps: 100,
  termSteps: 4,
};

const ESCROW_FIELDS = [
  ESCROW_DATUM.borrower, ESCROW_DATUM.tokenName, ESCROW_DATUM.notePolicy,
  ESCROW_DATUM.principal, ESCROW_DATUM.collateral, ESCROW_DATUM.openedAt,
  ESCROW_DATUM.rateBps, ESCROW_DATUM.termSteps,
];

function settingsRef(outputIndex: number): SettingsRef {
  return settingsRefFor(
    {
      seedUtxo: { ...SEED_UTXO, outputIndex },
      authKeyHash: "00000000000000000000000000000000000000000000000000000000",
      applyDelay: 0,
    },
    0,
  );
}

function offlineDesk(settings: SettingsRef): LoanDeskContract {
  return new LoanDeskContract({
    provider: undefined as never,
    network: "preview",
    settings,
    interval: 10_000,
  });
}

describe("Bondra loan-desk off-chain", () => {
  it.runIf(bundled)("bundles both validators from the blueprint", () => {
    const { loanDesk, loanNote } = getBundledValidators();
    expect(loanDesk.length).toBeGreaterThan(0);
    expect(loanNote.length).toBeGreaterThan(0);
  });

  it.runIf(bundled)("derives a desk hash/address and note policy id", () => {
    const desk = offlineDesk(settingsRef(0));
    const { deskHash, deskAddress } = desk.getDeskScripts();
    expect(deskHash).toMatch(/^[0-9a-f]{56}$/);
    expect(deskAddress.startsWith("addr_test")).toBe(true);

    const tokenHex = "6c6f616e31";
    const scripts = desk.getNoteScripts(tokenHex, SEED_UTXO);
    expect(scripts.notePolicyId).toMatch(/^[0-9a-f]{56}$/);
    expect(scripts.unit).toBe(scripts.notePolicyId + tokenHex);
    expect(scripts.deskHash).toBe(deskHash);
  });

  it.runIf(bundled)("binds the desk address to the Settings instance", () => {
    const a = offlineDesk(settingsRef(0)).getDeskScripts();
    const b = offlineDesk(settingsRef(1)).getDeskScripts();
    expect(b.deskHash).not.toBe(a.deskHash);
    expect(b.deskAddress).not.toBe(a.deskAddress);
  });

  it("round-trips PoolDatum and LoanEscrowDatum encodings", () => {
    expect(decodeDeskDatum(serializeData(poolDatumData(), "Mesh"))).toBeNull();
    const datum = { ...ESCROW_DATUM, rateBps: 0, principal: 9_007_199_254_740_993n };
    expect(decodeDeskDatum(serializeData(loanEscrowDatumData(datum), "Mesh"))).toEqual(datum);
  });

  it("rejects desk datums with missing, extra, or wrongly typed fields", () => {
    for (const malformed of [
      mConStr0([0]),
      mConStr1(ESCROW_FIELDS.slice(0, -1)),
      mConStr1([...ESCROW_FIELDS, 0]),
      mConStr1([0, ...ESCROW_FIELDS.slice(1)]),
    ]) {
      expect(() => decodeDeskDatum(serializeData(malformed, "Mesh"))).toThrow();
    }
  });

  it("rejects escrow fields that cannot be represented exactly as JS numbers", () => {
    const datum = mConStr1([...ESCROW_FIELDS.slice(0, -1), 9_007_199_254_740_993n]);
    expect(() => decodeDeskDatum(serializeData(datum, "Mesh"))).toThrow();
  });

  it.runIf(bundled)("scans mixed outputs for pool value and the exact note unit", async () => {
    const desk = offlineDesk(settingsRef(0));
    const { deskAddress } = desk.getDeskScripts();
    const output = (outputIndex: number, plutusData?: string): UTxO => ({
      input: { ...SEED_UTXO, outputIndex },
      output: { address: deskAddress, amount: [{ unit: "lovelace", quantity: "2000000" }], plutusData },
    });
    const pool = output(4, serializeData(poolDatumData(), "Mesh"));
    const escrow = output(5, serializeData(loanEscrowDatumData(ESCROW_DATUM), "Mesh"));
    const fetchAddressUTxOs = vi.fn().mockResolvedValue([
      output(0),
      output(1, "d879"),
      output(2, serializeData(mConStr0([0]), "Mesh")),
      output(3, serializeData(mConStr1([...ESCROW_FIELDS, 0]), "Mesh")),
      pool,
      escrow,
    ]);
    const loan = new LoanDesk({
      provider: { fetchAddressUTxOs } as BondraProvider,
      network: "preview",
      wallet: undefined as never,
      desk,
      interval: desk.interval,
    });

    await expect(loan.poolUtxos()).resolves.toEqual([pool]);
    await expect(loan.poolBalance()).resolves.toBe(2_000_000n);
    await expect(loan.escrows()).resolves.toEqual([{ utxo: escrow, datum: ESCROW_DATUM }]);
    const unit = ESCROW_DATUM.notePolicy + ESCROW_DATUM.tokenName;
    await expect(loan.escrowForUnit(unit)).resolves.toEqual({ utxo: escrow, datum: ESCROW_DATUM });
    await expect(loan.escrowForUnit("44".repeat(28) + ESCROW_DATUM.tokenName)).resolves.toBeUndefined();

    const providerError = new Error("Indexer unavailable");
    fetchAddressUTxOs.mockRejectedValue(providerError);
    await expect(loan.poolUtxos()).rejects.toBe(providerError);
    await expect(loan.escrows()).rejects.toBe(providerError);
  });
});
