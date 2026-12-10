import { mConStr0, serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  decodeSettings,
  DEFAULT_PROTOCOL_SETTINGS,
  protocolSettingsData,
  type ProtocolSettingsValue,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";

const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

const VALUE: ProtocolSettingsValue = {
  paused: true,
  interestBpsPerStep: 250,
  maxLtvBps: 6000,
  loanTermSteps: 6,
};

describe("ProtocolSettings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773");
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(settingsRefFor(DEPLOYMENT, 0).policyId);
  });

  it("round-trips the full 4-field value through the datum", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: protocolSettingsData(VALUE),
        next: protocolSettingsData(DEFAULT_PROTOCOL_SETTINGS),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({
      ...VALUE,
      pending: { ...DEFAULT_PROTOCOL_SETTINGS, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({
        current: protocolSettingsData(DEFAULT_PROTOCOL_SETTINGS),
        next: null,
        nextApply: null,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor).state).toEqual({ ...DEFAULT_PROTOCOL_SETTINGS, pending: null });
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: mConStr0([5]), next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeSettings(cbor)).toThrow(/not a ProtocolSettings record/);
  });
});
