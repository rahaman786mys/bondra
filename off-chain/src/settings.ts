import {
  type BuiltTx,
  type Data,
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  mConStr0,
  mConStr1,
  networkConfig,
  type NetworkInput,
  resolveScriptHash,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";

import { findSettingsUtxo, type BondraProvider, type SettingsRef } from "./contract.js";

// Version note: @contracts-library/meshjs (package.json) ships the Settings
// validator that the on-chain code reads through contracts-library-aiken
// (../on-chain/aiken.toml). Bump the two together.
//
// The protocol's Settings instance, driven through @contracts-library/meshjs
// (beta). It holds Bondra's `ProtocolSettings` record
// `{ pause_protocol, interest_bps_per_step, max_ltv_bps, loan_term_steps }`,
// read by every loan-desk validator on spend. Changing it takes two
// transactions: `propose` writes the new value as pending, and `apply` makes
// it current once `applyDelay` ms have passed since the proposal's validity
// window closed. The library gives each transaction as Mesh `TxBuilder`
// parts; this module builds them, the same way ./loan.ts builds the desk
// transactions.
//
// Like ./contract.ts, this module has no Node-only dependencies.

/** How long a propose transaction stays valid. */
export const PROPOSE_TTL_MS = 180_000;

/** Bondra's protocol-wide settings (mirrors on-chain/lib/protocol_settings.ak). */
export type ProtocolSettingsValue = {
  paused: boolean;
  /** Interest per coupon step, basis points of principal (10000 = 100%). */
  interestBpsPerStep: number;
  /** Max loan-to-value at open, basis points of collateral (10000 = 100%). */
  maxLtvBps: number;
  /** Loan term in coupon steps; deadline = opened_at + term * interval. */
  loanTermSteps: number;
};

/** Default live settings: unpaused, 1% per step, 50% max LTV, 4-step term. */
export const DEFAULT_PROTOCOL_SETTINGS: ProtocolSettingsValue = {
  paused: false,
  interestBpsPerStep: 100,
  maxLtvBps: 5000,
  loanTermSteps: 4,
};

/**
 * The chain's "now": the latest block's time (POSIX ms). Validity ranges built
 * from it never start ahead of the slot the node checks them against, as the
 * local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/**
 * Everything needed to re-derive a Settings instance: its one-shot seed UTxO,
 * the key that may propose and apply changes, and the apply delay. Persist it
 * (see `saveDeployment` in ./node.ts); the loan desk is bound to it.
 */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  /** Payment key hash allowed to propose and apply changes. */
  authKeyHash: string;
  /** Minimum ms between a proposal's validity window and its apply. */
  applyDelay: number;
};

/** The current value and any pending proposal. */
export type SettingsState = ProtocolSettingsValue & {
  pending: (ProtocolSettingsValue & { applyAfter: number }) | null;
};

export function sameSettingsValue(a: ProtocolSettingsValue, b: ProtocolSettingsValue): boolean {
  return a.paused === b.paused && a.interestBpsPerStep === b.interestBpsPerStep &&
    a.maxLtvBps === b.maxLtvBps && a.loanTermSteps === b.loanTermSteps;
}

/** The contracts-library parameters of a deployment. */
export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/** The parameterised settings script (typed variant: `Constr(0, [_])` values). */
export function settingsScriptFor(deployment: SettingsDeployment) {
  return settingsTypedScript(settingsParams(deployment));
}

/** The settings NFT and address the loan-desk validators read. */
export function settingsRefFor(
  deployment: SettingsDeployment,
  networkId: number,
): SettingsRef {
  const script = settingsScriptFor(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

/**
 * `ProtocolSettings` as Plutus data, enveloped for the typed settings
 * validator: `Constr 0 [Constr 0 [Bool, Int, Int, Int]]`, where `False` is
 * `Constr 0 []` and `True` is `Constr 1 []`. The outer single-field
 * constructor is what `settings_typed.validate_datum` requires; the inner
 * record is Bondra's settings (mirrors `protocol_settings.ak`).
 */
export function protocolSettingsData(value: ProtocolSettingsValue): Data {
  return mConStr0([
    mConStr0([
      value.paused ? mConStr1([]) : mConStr0([]),
      value.interestBpsPerStep,
      value.maxLtvBps,
      value.loanTermSteps,
    ]),
  ]);
}

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
};

/**
 * A Plutus constructor index, or null for any other value. Every JS object
 * inherits a `constructor` property, so check its type, not its presence.
 */
function constrIndex(value: PlutusJson | undefined): number | null {
  const index = value?.constructor;
  return typeof index === "number" || typeof index === "bigint" ? Number(index) : null;
}

function decodeValue(value: PlutusJson | undefined): ProtocolSettingsValue {
  // Unwrap the typed-settings envelope: Constr 0 [record].
  const record = value?.fields?.[0];
  const flag = constrIndex(record?.fields?.[0]);
  const [bps, ltv, term] = record?.fields?.slice(1) ?? [];
  if (
    constrIndex(value) !== 0 ||
    value?.fields?.length !== 1 ||
    constrIndex(record) !== 0 ||
    (flag !== 0 && flag !== 1) ||
    bps?.int === undefined ||
    ltv?.int === undefined ||
    term?.int === undefined
  ) {
    throw new Error("Settings value is not a ProtocolSettings record");
  }
  return {
    paused: flag === 1,
    interestBpsPerStep: Number(bps.int),
    maxLtvBps: Number(ltv.int),
    loanTermSteps: Number(term.int),
  };
}

/** Plutus `Option`: `Constr 0 [x]` is Some(x), `Constr 1 []` is None. */
function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  return constrIndex(value) === 0 ? (value?.fields?.[0] ?? null) : null;
}

/** Decode the Settings UTxO's inline datum. */
export function decodeSettings(datumCbor: string): {
  state: SettingsState;
  datum: SettingsDatum;
} {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [current, next, nextApply] = json.fields ?? [];
  const value = decodeValue(current);
  const nextValue = decodeOption(next);
  const nextApplyValue = decodeOption(nextApply);
  const pending =
    nextValue && nextApplyValue?.int !== undefined
      ? { ...decodeValue(nextValue), applyAfter: Number(nextApplyValue.int) }
      : null;
  return {
    state: { ...value, pending },
    datum: {
      current: protocolSettingsData(value),
      next: pending ? protocolSettingsData(pending) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

/** The payment key hash behind a change address. */
function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error("The wallet's change address has no payment key");
  return pubKeyHash;
}

export type SettingsInput = {
  /**
   * Reads chain state (UTxOs, protocol parameters, cost models) and submits.
   * Give the wallet the same provider object (see `BondraProvider`).
   */
  provider: BondraProvider;
  /** The wallet that pays, signs, and holds the key that may change Settings. */
  wallet: TxWallet;
  /** "preview", "preprod", "mainnet", or a devnet's `customNetwork(...)`. */
  network: NetworkInput;
};

/**
 * Build the transaction that launches a new Settings instance owned by the
 * wallet's key: it spends a wallet UTxO as the one-shot seed, mints the
 * settings NFT and locks it with the given value (defaults: unpaused, 1%
 * per step, 50% max LTV, 4-step term). Returns the built, UNSIGNED
 * transaction and the deployment to persist once it is submitted.
 */
export async function launchSettings(
  input: SettingsInput & {
    applyDelay?: number;
    value?: ProtocolSettingsValue;
    /** Back-compat shorthand for `value.paused`. */
    paused?: boolean;
  },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("No UTxOs found in wallet");

  const authKeyHash = paymentKeyHash(changeAddress);
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay: input.applyDelay ?? 0,
  };
  const value: ProtocolSettingsValue = {
    ...DEFAULT_PROTOCOL_SETTINGS,
    ...input.value,
    ...(input.paused !== undefined ? { paused: input.paused } : {}),
  };

  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: protocolSettingsData(value),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: authKeyHash },
    networkId: networkConfig(input.network).networkId === 1 ? 1 : 0,
  });
  const built = await builder.build(parts, { payer: input.wallet });
  return { built, deployment };
}

/** A launched Settings instance: read it, propose a change, apply it. */
export class ProtocolSettings {
  readonly ref: SettingsRef;
  private readonly input: SettingsInput;
  private readonly deployment: SettingsDeployment;
  private readonly builder: TxBuilder;

  constructor(input: SettingsInput & { deployment: SettingsDeployment }) {
    this.input = input;
    this.deployment = input.deployment;
    this.ref = settingsRefFor(input.deployment, networkConfig(input.network).networkId);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** The Settings UTxO and its decoded datum. */
  async fetch(): Promise<{ utxo: UTxO; state: SettingsState; datum: SettingsDatum }> {
    const utxo = await findSettingsUtxo(this.input.provider, this.ref);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.ref.address}. ` +
          "Launch it first (`just settings-init`).",
      );
    }
    return { utxo, ...decodeSettings(utxo.output.plutusData!) };
  }

  /** The current value and any pending proposal. */
  async read(): Promise<SettingsState> {
    return (await this.fetch()).state;
  }

  /**
   * Build the transaction that proposes a full new settings value, valid
   * from `now` (default: the chain's). Returns the built, UNSIGNED
   * transaction and the earliest time (POSIX ms) it can be applied.
   */
  async proposeSettings(
    value: ProtocolSettingsValue,
    now?: number,
  ) {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    return this.buildProposal(value, validFrom, utxo, datum);
  }

  private async buildProposal(value: ProtocolSettingsValue, validFrom: number, utxo: UTxO, datum: SettingsDatum) {
    const timing = {
      validFrom,
      applyDelay: this.deployment.applyDelay,
      ttlMs: PROPOSE_TTL_MS,
    };
    const parts = proposeParts({
      ...timing,
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      newValue: protocolSettingsData(value),
      proposeAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    const built = await this.builder.build(parts, { payer: this.input.wallet });
    return { built, value, applyAfter: proposalTiming(timing).nextApply };
  }

  /** Propose toggling only the pause flag (rates preserved). */
  async proposePaused(paused: boolean, now?: number) {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, state: { pending: _pending, ...current }, datum } = await this.fetch();
    return this.buildProposal({ ...current, paused }, validFrom, utxo, datum);
  }

  /**
   * Build the transaction that makes the pending proposal current, valid
   * from `now` (default: the chain's). Fails if there is none, or if that
   * time has not reached its `applyAfter`. Returns the built, UNSIGNED tx.
   */
  async apply(now?: number, expected?: NonNullable<SettingsState["pending"]>): Promise<BuiltTx> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum, state } = await this.fetch();
    if (expected && (!state.pending || state.pending.applyAfter !== expected.applyAfter || !sameSettingsValue(state.pending, expected))) {
      throw new Error("The pending Settings proposal changed. Refresh Preprod and review it before applying.");
    }
    const parts = applyParts({
      script: settingsScriptFor(this.deployment),
      settingsUtxo: utxo,
      datum,
      validFrom,
      applyAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    return this.builder.build(parts, { payer: this.input.wallet });
  }
}
