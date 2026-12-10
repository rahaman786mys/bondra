import {
  BuiltTx,
  deserializeAddress,
  type IFetcher,
  networkConfig,
  type NetworkInput,
  referenceInput,
  spend,
  guard,
  mint,
  output,
  validity,
  TxBuilder,
  type TxWallet,
  UTxO,
  pubKeyAddress,
  resolveScriptHash,
  serializeAddressObj,
} from "@meshsdk/core";
import { slotStart } from "@contracts-library/meshjs";

import {
  decodeDeskDatum,
  deskRedeemer,
  findSettingsUtxo,
  LANGUAGE_VERSION,
  LoanDeskContract,
  loanEscrowDatumData,
  noteRedeemer,
  poolDatumData,
  type BondraProvider,
  type LoanEscrowDatum,
  type SeedUtxo,
} from "./contract.js";
import { chainTime, type ProtocolSettingsValue } from "./settings.js";

// Loan-desk transaction builders (open / repay / liquidate / fund pool).
//
// One desk script address holds both pool UTxOs (`PoolDatum`) and escrow
// UTxOs (`LoanEscrowDatum`); the on-chain validator dispatches by datum.
//   open:     spend seed + pool (Lend), mint note +1, create escrow output
//             with collateral, pool continuation reduced by principal.
//   repay:    spend escrow (Repay, borrower-signed) + pool (Settle), burn
//             note, pool continuation gains principal + interest, collateral
//             returns to the borrower's enterprise address.
//   liquidate: same settlement, escrow branch Liquidate, validity strictly
//             after the deadline.

export type { LoanEscrowDatum } from "./contract.js";
export { decodeDeskDatum } from "./contract.js";

export type LoanDeskInput = {
  provider: BondraProvider;
  network: NetworkInput;
  wallet: TxWallet;
  desk: LoanDeskContract;
  /** Bond coupon interval in ms; must match the desk script's parameter. */
  interval: number;
};

const lovelaceOf = (u: UTxO): bigint =>
  BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

const hasUnit = (u: UTxO, unit: string): boolean =>
  u.output.amount.some((a) => a.unit === unit && BigInt(a.quantity) > 0n);

/** Steps elapsed between `openedAt` and a validity bound, capped at the
 * term. On-chain pricing reads the UPPER bound, so pass that one. */
export function stepsElapsed(
  openedAt: number,
  upperBound: number,
  interval: number,
  termSteps: number,
): number {
  if (upperBound <= openedAt) return 0;
  return Math.min(Math.floor((upperBound - openedAt) / interval), termSteps);
}

/** Debt (principal + linear interest) at a snapshot rate — mirrors `debt_with`. */
export function debtOf(principal: bigint, rateBps: number, steps: number): bigint {
  return principal + (principal * BigInt(rateBps) * BigInt(steps)) / 10_000n;
}

/** The token name for a loan: hex of an ASCII label (≤32 bytes on chain). */
export function loanTokenName(label: string): string {
  // TextEncoder, not Buffer: this module is browser-safe (the UI imports it).
  const hex = Array.from(new TextEncoder().encode(label))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (hex.length > 64) throw new Error("loan token name exceeds 32 bytes");
  return hex;
}

export class LoanDesk {
  private readonly provider: BondraProvider;
  private readonly wallet: TxWallet;
  private readonly network: NetworkInput;
  readonly desk: LoanDeskContract;
  readonly interval: number;
  private readonly builder: TxBuilder;

  constructor(input: LoanDeskInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.network = input.network;
    this.desk = input.desk;
    this.interval = input.interval;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  get scripts() {
    return this.desk.getDeskScripts();
  }

  /** All unspent pool UTxOs at the desk (PoolDatum), fresh from chain. */
  async poolUtxos(): Promise<UTxO[]> {
    const { deskAddress } = this.scripts;
    const utxos = await this.provider.fetchAddressUTxOs(deskAddress);
    return utxos.filter(
      (u) => u.output.plutusData !== undefined && decodeDeskDatum(u.output.plutusData) === null,
    );
  }

  /** Total lovelace in the pool right now. */
  async poolBalance(): Promise<bigint> {
    return (await this.poolUtxos()).reduce((acc, u) => acc + lovelaceOf(u), 0n);
  }

  /**
   * Escrow UTxO for a loan note, with its decoded datum. `unit` is the note's
   * asset unit (policy id + token name). Escrows carry no token (the note
   * lives in the borrower's wallet), so scan the desk and match the *pinned*
   * policy and token name from the datum.
   */
  async escrowForUnit(
    unit: string,
  ): Promise<{ utxo: UTxO; datum: LoanEscrowDatum } | undefined> {
    for (const { utxo, datum } of await this.escrows()) {
      if (unit === datum.notePolicy + datum.tokenName) {
        return { utxo, datum };
      }
    }
    return undefined;
  }

  /** All escrow UTxOs at the desk with decoded datums (fresh from chain). */
  async escrows(): Promise<{ utxo: UTxO; datum: LoanEscrowDatum }[]> {
    const { deskAddress } = this.scripts;
    const utxos = await this.provider.fetchAddressUTxOs(deskAddress);
    const found: { utxo: UTxO; datum: LoanEscrowDatum }[] = [];
    for (const utxo of utxos) {
      if (utxo.output.plutusData === undefined) continue;
      const datum = decodeDeskDatum(utxo.output.plutusData);
      if (datum) found.push({ utxo, datum });
    }
    return found;
  }

  private async settingsUtxo(): Promise<UTxO> {
    const utxo = await findSettingsUtxo(this.provider, this.desk.settings);
    if (utxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.desk.settings.address}. ` +
          "Launch the Settings instance first (`just settings-init`).",
      );
    }
    return utxo;
  }

  private borrowerKeyHash(address: string): string {
    const { pubKeyHash } = deserializeAddress(address);
    if (!pubKeyHash) throw new Error("borrower address has no payment key");
    return pubKeyHash;
  }

  private enterpriseAddress(borrowerHash: string): string {
    return serializeAddressObj(
      pubKeyAddress(borrowerHash),
      (networkConfig(this.network).networkId === 1 ? 1 : 0) as 0 | 1,
    );
  }

  /**
   * Fund the pool: lock `lovelace` at the desk address under PoolDatum.
   * Creation is permissionless (no validator runs on output creation);
   * later spends are gated by the desk script.
   */
  async fundPool(lovelace: bigint): Promise<BuiltTx> {
    const { deskAddress } = this.scripts;
    return this.builder.build(
      [
        output({
          address: deskAddress,
          value: { lovelace },
          datum: { type: "inline", data: poolDatumData() },
          label: "pool",
        }),
      ],
      { payer: this.wallet },
    );
  }

  /**
   * Open a loan: lock `collateral` lovelace in an escrow, borrow `principal`
   * from the pool. A fresh wallet UTxO seeds the one-shot note policy, and
   * `opened_at` is the slot-aligned upper validity bound (so the interest
   * clock starts exactly at the slot the tx lands in).
   *
   * `seed` is chosen by the caller and must be the SAME UTxO it used to derive
   * the note script (`LoanDeskContract.getNoteScripts`): the policy id depends
   * on that out-ref, so deriving from one UTxO and spending another would mint
   * a note nobody can burn. The builder fails loudly if the seed is gone.
   *
   * The note ends in the borrower's wallet. Returns the built UNSIGNED tx.
   */
  async openLoan(params: {
    tokenName: string;
    collateral: bigint;
    principal: bigint;
    /** The seed UTxO the caller used to derive the note policy. */
    seed: SeedUtxo;
    /** Live settings: the rate and term are snapshotted into the escrow. */
    settings: ProtocolSettingsValue;
  }): Promise<BuiltTx> {
    const tokenNameHex = loanTokenName(params.tokenName);
    const { deskScript, deskAddress, deskHash } = this.scripts;
    const { utxos, changeAddress } = await this.builder.readPayer(this.wallet);
    const seed = utxos.find(
      (u) => u.txHash === params.seed.txHash && u.outputIndex === params.seed.outputIndex,
    );
    if (seed === undefined) {
      throw new Error(
        "The seed UTxO chosen for this loan is no longer in the wallet; " +
          "open again so the note policy and the spent seed match.",
      );
    }
    const seedRef: SeedUtxo = { txHash: params.seed.txHash, outputIndex: params.seed.outputIndex };
    const noteScript = this.desk.noteCbor(tokenNameHex, seedRef, deskHash);
    const notePolicyId = resolveScriptHash(noteScript, LANGUAGE_VERSION);

    const pools = await this.poolUtxos();
    if (pools.length === 0) {
      throw new Error("Loan pool is empty. Fund it first (`just fund-pool <ada>`).");
    }
    const poolIn = pools.reduce((acc, u) => acc + lovelaceOf(u), 0n);
    if (poolIn < params.principal + 2_000_000n) {
      throw new Error(
        `Pool holds ${poolIn} lovelace; need principal + continuation min-ADA.`,
      );
    }

    const borrower = this.borrowerKeyHash(changeAddress);
    const now = await chainTime(this.provider);
    // A generous upper bound: evaluation against a public provider can take
    // tens of seconds, and an expired validity range is rejected by the node.
    // opened_at = validUntil, so the interest clock starts at the slot the tx
    // lands in, never earlier.
    const validUntil = slotStart(this.builder, now + 180_000);

    // Mirror the validator's open-time bounds before signing: LTV at open and
    // debt at maturity must both fit inside the collateral.
    const { settings } = params;
    if (settings.maxLtvBps < 1 || settings.maxLtvBps > 10_000) {
      throw new Error(`Settings max LTV is out of range: ${settings.maxLtvBps} bps`);
    }
    if (params.principal * 10_000n > params.collateral * BigInt(settings.maxLtvBps)) {
      throw new Error(
        `LTV exceeds ${(settings.maxLtvBps / 100).toFixed(2)}% — add collateral or lower principal.`,
      );
    }
    if (
      debtOf(params.principal, settings.interestBpsPerStep, settings.loanTermSteps) >
      params.collateral
    ) {
      throw new Error(
        "Debt at maturity would exceed the collateral — lower the principal or add collateral.",
      );
    }

    const datum: LoanEscrowDatum = {
      borrower,
      tokenName: tokenNameHex,
      notePolicy: notePolicyId,
      principal: params.principal,
      collateral: params.collateral,
      openedAt: validUntil,
      rateBps: settings.interestBpsPerStep,
      termSteps: settings.loanTermSteps,
    };

    return this.builder.build(
      [
        spend.pubKey({ utxo: seed, label: "seed" }),
        ...pools.map((utxo) =>
          spend.plutus({
            utxo,
            script: { code: deskScript, version: LANGUAGE_VERSION },
            redeemer: { data: deskRedeemer("Lend", notePolicyId, tokenNameHex) },
            label: "pool",
          }),
        ),
        mint.plutus({
          script: { code: noteScript, version: LANGUAGE_VERSION },
          redeemer: { data: noteRedeemer("Mint") },
          assets: { [tokenNameHex]: 1n },
        }),
        output({
          address: deskAddress,
          value: { lovelace: params.collateral },
          datum: { type: "inline", data: loanEscrowDatumData(datum) },
          label: "escrow",
        }),
        output({
          address: deskAddress,
          value: { lovelace: poolIn - params.principal },
          datum: { type: "inline", data: poolDatumData() },
          label: "poolContinuation",
        }),
        referenceInput({ utxo: await this.settingsUtxo(), label: "settings" }),
        validity({ from: now, until: validUntil }),
      ],
      { payer: this.wallet },
    );
  }

  /**
   * Shared close builder. The payer must hold the loan note. The note
   * policy was parameterised by the open tx's seed UTxO — unrecoverable
   * from chain state alone — so the caller passes `noteScript`/
   * `notePolicyId` recorded at open (see `getNoteScripts` with that seed).
   * The burn is checked on-chain against both.
   */
  private async closeLoan(params: {
    escrowUtxo: UTxO;
    datum: LoanEscrowDatum;
    noteScript: string;
    notePolicyId: string;
    action: "Repay" | "Liquidate";
    validFrom: number;
    validUntil: number;
  }): Promise<BuiltTx> {
    const { deskScript, deskAddress } = this.scripts;
    const { datum } = params;
    const pools = await this.poolUtxos();
    if (pools.length === 0) throw new Error("Loan pool is empty.");

    // The validator prices interest at the UPPER validity bound, so the debt
    // is computed from the same `validUntil` the tx carries. The rate and term
    // come from the escrow's open-time snapshot — never live Settings.
    const steps = stepsElapsed(datum.openedAt, params.validUntil, this.interval, datum.termSteps);
    const debt = debtOf(datum.principal, datum.rateBps, steps);
    const poolIn = pools.reduce((acc, u) => acc + lovelaceOf(u), 0n);
    const borrowerAddress = this.enterpriseAddress(datum.borrower);
    // Repay: the borrower funds the debt and keeps the full collateral.
    // Liquidate: the debt is recovered from the collateral, the remainder
    // returns to the borrower.
    const collateralReturn =
      params.action === "Liquidate" ? datum.collateral - debt : datum.collateral;
    if (collateralReturn < 0n) {
      throw new Error("Debt exceeds the collateral — this loan cannot be liquidated.");
    }

    return this.builder.build(
      [
        spend.plutus({
          utxo: params.escrowUtxo,
          script: { code: deskScript, version: LANGUAGE_VERSION },
          redeemer: { data: deskRedeemer(params.action) },
          label: "escrow",
        }),
        ...pools.map((utxo) =>
          spend.plutus({
            utxo,
            script: { code: deskScript, version: LANGUAGE_VERSION },
            redeemer: { data: deskRedeemer("Settle", params.notePolicyId, datum.tokenName) },
            label: "pool",
          }),
        ),
        mint.plutus({
          script: { code: params.noteScript, version: LANGUAGE_VERSION },
          redeemer: { data: noteRedeemer("Burn") },
          assets: { [datum.tokenName]: -1n },
        }),
        output({
          address: borrowerAddress,
          value: { lovelace: collateralReturn },
          label: "collateralReturn",
        }),
        output({
          address: deskAddress,
          value: { lovelace: poolIn + debt },
          datum: { type: "inline", data: poolDatumData() },
          label: "poolContinuation",
        }),
        referenceInput({ utxo: await this.settingsUtxo(), label: "settings" }),
        // Repay requires the borrower's signature on-chain
        // (`extra_signatories`); Mesh v2 does not add it automatically for
        // enterprise collateral returns, so state it as a guard part.
        // Liquidate needs no signature.
        ...(params.action === "Repay"
          ? [guard.pubKey({ keyHash: datum.borrower, label: "borrower" })]
          : []),
        validity({ from: params.validFrom, until: params.validUntil }),
      ],
      { payer: this.wallet },
    );
  }

  /**
   * Repay a loan: borrower signs, debt settles into the pool, collateral
   * returns to the borrower's enterprise address. `noteScript` is the
   * parameterised note policy from open time (kept by the CLI/UI in its
   * deployment record); the burn is checked on-chain against it.
   */
  async repayLoan(params: {
    escrowUtxo: UTxO;
    datum: LoanEscrowDatum;
    noteScript: string;
    notePolicyId: string;
  }): Promise<BuiltTx> {
    const now = await chainTime(this.provider);
    const validFrom = slotStart(this.builder, now);
    const validUntil = slotStart(this.builder, now + 60_000);
    return this.closeLoan({ ...params, action: "Repay", validFrom, validUntil });
  }

  /**
   * Liquidate after the deadline: validity lower bound is strictly after
   * `opened_at + term * interval` (slot-aligned +1ms). Anyone holding the
   * note may call it; the borrower need not sign.
   */
  async liquidateLoan(params: {
    escrowUtxo: UTxO;
    datum: LoanEscrowDatum;
    noteScript: string;
    notePolicyId: string;
  }): Promise<BuiltTx> {
    const deadline = params.datum.openedAt + params.datum.termSteps * this.interval;
    const now = await chainTime(this.provider);
    const validFrom = slotStart(this.builder, Math.max(now, deadline + 1));
    const validUntil = slotStart(this.builder, validFrom + 60_000);
    return this.closeLoan({ ...params, action: "Liquidate", validFrom, validUntil });
  }

  /** The note unit held by a wallet address, if any (for display/lookup). */
  async noteUtxoAt(address: string, unit: string): Promise<UTxO | undefined> {
    const utxos = await this.provider.fetchAddressUTxOs(address, unit);
    return utxos.find((u) => hasUnit(u, unit));
  }
}
