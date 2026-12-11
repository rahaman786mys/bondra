import {
  applyParamsToScript,
  BuiltTx,
  type Data,
  deserializeDatum,
  IFetcher,
  Integer,
  ISubmitter,
  List,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  NetworkInput,
  resolveScriptHash,
  TxBuilder,
  TxWallet,
  UTxO,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";

// Core, framework-agnostic bindings for the Bondra loan desk, gated by the
// contracts-library Settings protocol (beta). This module has no Node-only
// dependencies (no `fs`), so it is safe to import in a browser frontend as
// well as a backend. The on-chain blueprint is bundled in at build time
// from ../blueprint/plutus.json (see scripts/bundle-blueprint.mjs), so the
// contract always knows its validators — consumers never supply them.
//
// The loan-desk validators (`bondra.loan_desk.spend`, `bondra.loan_note.mint`)
// read the Settings UTxO (a reference input) and refuse new lending/settlement
// while `pause_protocol` is true. Which Settings instance they read is fixed
// by their parameters (`SettingsRef`).

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named; the index signatures tolerate the
 * many other fields a real plutus.json carries (preamble, redeemer, datum, …).
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** The two compiled validators the loan-desk flow needs. */
export type BondraValidators = {
  /** Compiled code of the `loan_desk` spend validator (pool + escrows). */
  loanDesk: string;
  /** Compiled code of the `loan_note` minting policy. */
  loanNote: string;
};

/** A reference to the seed UTxO that parameterises a loan note. */
export type SeedUtxo = {
  txHash: string;
  outputIndex: number;
};

/**
 * The Settings instance the loan desk is gated by: the settings NFT
 * (policy id + hex token name) and the address of the UTxO holding it. See
 * `settingsRefFor` in ./settings.ts.
 */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

// Aiken prefixes validator titles with their module name, e.g.
// "bondra.loan_desk.spend". We match on the "<validator>.<purpose>" suffix so
// the lookup is independent of the module (file) name.
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

/** Pull the loan_desk (spend) and loan_note (mint) validators out of a blueprint. */
export function getBondraValidators(blueprint: Blueprint): BondraValidators {
  return {
    loanDesk: findValidator(blueprint, "loan_desk.spend"),
    loanNote: findValidator(blueprint, "loan_note.mint"),
  };
}

/** The blueprint inlined at build time, or null if none was bundled. */
export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * The Bondra validators bundled at build time. Throws if none was bundled —
 * build the on-chain component and run the off-chain `just build`.
 */
export function getBundledValidators(): BondraValidators {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the " +
        "off-chain `just build`.",
    );
  }
  return getBondraValidators(bundledBlueprint);
}

/**
 * Where the contracts read the chain and send transactions. Every Mesh
 * provider (BlockfrostProvider, YaciProvider, ...) is both. Give a MeshWallet
 * the same provider object: its UTxO reads are cached for 10 s, and a submit
 * clears that cache.
 */
export type BondraProvider = IFetcher & ISubmitter;

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

// ---------------------------------------------------------------------------
// Loan-desk datum / redeemer encodings (mirror on-chain/validators/bondra.ak)
// ---------------------------------------------------------------------------

/** Inline datum of an escrow UTxO (`LoanEscrowDatum`, DeskDatum ctor 1). */
export type LoanEscrowDatum = {
  borrower: string;
  tokenName: string;
  /** The loan-note policy id this loan is bound to (pinned at open). */
  notePolicy: string;
  principal: bigint;
  collateral: bigint;
  openedAt: number;
  /** Settings rate snapshotted at open (basis points per step). */
  rateBps: number;
  /** Settings term snapshotted at open (coupon steps). */
  termSteps: number;
};

/** `PoolDatum` — ctor 0, no fields. Marks lending-pool UTxOs at the desk. */
export function poolDatumData(): Data {
  return mConStr0([]);
}

/** `LoanEscrowDatum { borrower, token_name, note_policy, principal, collateral, opened_at, rate_bps, term_steps }`. */
export function loanEscrowDatumData(d: LoanEscrowDatum): Data {
  return mConStr1([
    d.borrower,
    d.tokenName,
    d.notePolicy,
    d.principal,
    d.collateral,
    d.openedAt,
    d.rateBps,
    d.termSteps,
  ]);
}

/** Desk redeemers: Repay 0 / Liquidate 1 / Settle 2 / Lend 3. */
export function deskRedeemer(action: "Repay" | "Liquidate"): Data;
export function deskRedeemer(
  action: "Settle" | "Lend",
  notePolicy: string,
  noteName: string,
): Data;
export function deskRedeemer(
  action: "Repay" | "Liquidate" | "Settle" | "Lend",
  notePolicy?: string,
  noteName?: string,
): Data {
  switch (action) {
    case "Repay":
      return mConStr0([]);
    case "Liquidate":
      return mConStr1([]);
    case "Settle":
      return mConStr2([notePolicy!, noteName!]);
    case "Lend":
      return mConStr3([notePolicy!, noteName!]);
  }
}

/** Note redeemers: Mint 0 / Burn 1. */
export function noteRedeemer(action: "Mint" | "Burn"): Data {
  return action === "Mint" ? mConStr0([]) : mConStr1([]);
}

type PlutusJson = {
  constructor?: number | bigint;
  bytes?: string;
  int?: number | bigint;
  fields?: PlutusJson[];
};

/**
 * Decode a desk inline datum (CBOR hex) from a UTxO at the desk address.
 * Returns null for pool UTxOs, the escrow fields for escrows, and throws on
 * any other shape so callers never silently misread a loan.
 */
export function decodeDeskDatum(
  plutusData: string,
): LoanEscrowDatum | null {
  const { constructor: ctor, fields } = deserializeDatum<PlutusJson>(plutusData);
  if ((ctor === 0 || ctor === 0n) && fields?.length === 0) return null;
  if ((ctor !== 1 && ctor !== 1n) || fields?.length !== 8) {
    throw new Error("UTxO datum is not a DeskDatum");
  }
  const [borrower, tokenName, notePolicy, principal, collateral, openedAt, rateBps, termSteps] =
    fields;
  if (
    borrower?.bytes === undefined ||
    tokenName?.bytes === undefined ||
    notePolicy?.bytes === undefined ||
    principal?.int === undefined ||
    collateral?.int === undefined ||
    openedAt?.int === undefined ||
    rateBps?.int === undefined ||
    termSteps?.int === undefined
  ) {
    throw new Error("LoanEscrowDatum has an unexpected shape");
  }
  const time = Number(openedAt.int);
  const rate = Number(rateBps.int);
  const term = Number(termSteps.int);
  if (!Number.isSafeInteger(time) || !Number.isSafeInteger(rate) || !Number.isSafeInteger(term)) {
    throw new Error("LoanEscrowDatum has a time, rate or term outside the safe integer range");
  }
  return {
    borrower: borrower.bytes,
    tokenName: tokenName.bytes,
    notePolicy: notePolicy.bytes,
    principal: BigInt(principal.int),
    collateral: BigInt(collateral.int),
    openedAt: time,
    rateBps: rate,
    termSteps: term,
  };
}

/** Desk scans skip missing or invalid datums (`undefined`); `null` means a valid pool datum. */
export function tryDecodeDeskDatum(plutusData: string | null | undefined): LoanEscrowDatum | null | undefined {
  if (!plutusData) return undefined;
  try {
    return decodeDeskDatum(plutusData);
  } catch {
    return undefined;
  }
}

/**
 * The parameterised scripts and derived identifiers for the loan desk.
 * Useful on a frontend to display the desk address / a note policy id
 * without building a transaction.
 */
export type LoanDeskScripts = {
  deskScript: string;
  deskHash: string;
  deskAddress: string;
  noteScript: string;
  notePolicyId: string;
  /** The full asset unit (note policy id + hex token name) of the loan note. */
  unit: string;
};

export type LoanDeskContractInput = {
  /** Reads chain state (UTxOs, protocol parameters, cost models) and submits. */
  provider: BondraProvider;
  /**
   * The network transactions are built for: "preview", "preprod", "mainnet",
   * or a devnet's `customNetwork(...)`. Every address is checked against it.
   */
  network: NetworkInput;
  /** The wallet that pays, gets the change, and signs. */
  wallet: TxWallet;
  /** The Settings instance that can pause the desk. */
  settings: SettingsRef;
  /** Bond coupon interval in POSIX ms — interest steps and the loan deadline. */
  interval: number;
};

/**
 * Pure script derivation for the loan desk. No transaction building: the
 * open/repay/liquidate builders live in ./loan.ts and take this class's
 * scripts. Kept in contract.ts so both Node and browser code share one
 * derivation.
 */
export class LoanDeskContract {
  private readonly builder: TxBuilder;
  private readonly deskCompiledCode: string;
  private readonly noteCompiledCode: string;
  readonly settings: SettingsRef;
  readonly interval: number;

  constructor(input: {
    provider: BondraProvider;
    network: NetworkInput;
    settings: SettingsRef;
    interval: number;
    wallet?: TxWallet;
  }) {
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
    this.settings = input.settings;
    this.interval = input.interval;
    const validators = getBundledValidators();
    this.deskCompiledCode = validators.loanDesk;
    this.noteCompiledCode = validators.loanNote;
  }

  /** Apply (interval, settings_policy, settings_token_name) to the desk spend. */
  deskCbor(): string {
    return applyParamsToScript(
      this.deskCompiledCode,
      [this.interval, this.settings.policyId, this.settings.tokenName],
      "Mesh",
    );
  }

  /**
   * Apply (token_name, utxo_ref, desk_hash, settings_policy,
   * settings_token_name) to the one-shot note mint policy. `noteNameHex` is
   * the hex token name; `deskHash` is the parameterised desk script hash.
   */
  noteCbor(tokenNameHex: string, seed: SeedUtxo, deskHash: string): string {
    return applyParamsToScript(
      this.noteCompiledCode,
      [
        // Raw hex strings (not builtinByteString): Mesh's CST encoder treats
        // {bytes} objects as nested records and fails; plain hex strings
        // encode as bytestrings. The OutputReference record is built
        // directly for the same reason (constructor 0, [txHash, index]).
        tokenNameHex,
        mConStr0([seed.txHash, BigInt(seed.outputIndex)]),
        deskHash,
        this.settings.policyId,
        this.settings.tokenName,
      ] as never,
      "Mesh",
    );
  }

  /** The desk script, its hash and address — independent of any loan. */
  getDeskScripts(): { deskScript: string; deskHash: string; deskAddress: string } {
    const deskScript = this.deskCbor();
    const deskHash = resolveScriptHash(deskScript, LANGUAGE_VERSION);
    return {
      deskScript,
      deskHash,
      deskAddress: this.builder.scriptAddress({
        code: deskScript,
        version: LANGUAGE_VERSION,
      }),
    };
  }

  /**
   * Derive the parameterised note policy for a loan seeded by `seedUtxo`.
   * Pure: no wallet or network access, so it is safe to call from a frontend
   * to preview a policy id.
   */
  getNoteScripts(tokenNameHex: string, seed: SeedUtxo): LoanDeskScripts {
    const { deskScript, deskHash, deskAddress } = this.getDeskScripts();
    const noteScript = this.noteCbor(tokenNameHex, seed, deskHash);
    const notePolicyId = resolveScriptHash(noteScript, LANGUAGE_VERSION);
    return {
      deskScript,
      deskHash,
      deskAddress,
      noteScript,
      notePolicyId,
      unit: notePolicyId + tokenNameHex,
    };
  }

  /** The desk TxBuilder, for ./loan.ts to build parts with. */
  get txBuilder(): TxBuilder {
    return this.builder;
  }
}

/** Placeholder kept out of the public surface: see LoanDeskContract. */
export type { BuiltTx };
