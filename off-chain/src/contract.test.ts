import { describe, expect, it } from "vitest";
import { serializeData } from "@meshsdk/core";

import {
  decodeDeskDatum,
  getBundledValidators,
  hasBundledBlueprint,
  LoanDeskContract,
  loanEscrowDatumData,
  poolDatumData,
  type SettingsRef,
} from "./contract.js";
import { settingsRefFor } from "./settings.js";

const bundled = hasBundledBlueprint();

const SEED_UTXO = {
  txHash: "0000000000000000000000000000000000000000000000000000000000000000",
  outputIndex: 0,
};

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
    const datum = {
      borrower: "22".repeat(28),
      tokenName: "6c6f616e31",
      notePolicy: "33".repeat(28),
      principal: 1_000_000n,
      collateral: 2_000_000n,
      openedAt: 1_700_000_000_000,
      rateBps: 100,
      termSteps: 4,
    };
    expect(decodeDeskDatum(serializeData(loanEscrowDatumData(datum), "Mesh"))).toEqual(datum);
  });
});
