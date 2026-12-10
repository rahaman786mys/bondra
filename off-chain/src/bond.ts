import {
  applyBond,
  authorizeParts,
  type Bond,
  type BondConfig,
  bondDepositParts,
  type CertificateDatum,
  claimOwnerParts,
  couponName,
  createVaultParts,
  graduateOwnerParts,
  plbAddress,
  type RegistryNode,
  redeemParts,
  registerParts,
  scriptHashOf,
  slotStart,
  stepName,
  transferParts,
  vaultAddress,
  vaultTopUpParts,
  type CoreDeployment,
} from "@contracts-library/meshjs";
import {
  deserializeAddress,
  type BuiltTx,
  type NetworkInput,
  TxBuilder,
  type TxWallet,
  UTxO,
} from "@meshsdk/core";

import type { BondraProvider } from "./contract.js";
import { chainTime } from "./settings.js";

// Bond (CIP-113 event-triggered asset) transaction builders over
// @contracts-library/meshjs parts. The core deployment (applied CIP-113
// scripts + reference UTxOs) is supplied by the caller: on a devnet it comes
// from `deployCore` (./cip113/deploy.js, Node-only, never exported from the
// root); on a public network it must be re-derived from the genesis
// one-shot refs recorded in bondra.json (see ./node.ts).
//
// Slot math: `slotStart(builder, time)` (common) is computed with the same
// TxBuilder that builds the parts, so a bound at a slot start survives the
// builder's time→slot conversion unchanged.

export type {
  Bond,
  BondConfig,
  CertificateDatum,
  CoreDeployment,
  RegistryNode,
} from "@contracts-library/meshjs";
export {
  couponName,
  plbAddress,
  scriptHashOf,
  stepName,
  vaultAddress,
} from "@contracts-library/meshjs";

/** The registry origin node datum (before any bond is inserted). */
export const ORIGIN_NODE: RegistryNode = {
  key: "",
  next: "ff".repeat(30),
  mintingLogic: { kind: "key", hash: "" },
  transferLogic: { kind: "key", hash: "" },
  thirdPartyLogic: { kind: "key", hash: "" },
  unfrackingLogic: { kind: "key", hash: "" },
  globalStateCs: "",
};

export type BondClientInput = {
  provider: BondraProvider;
  network: NetworkInput;
  wallet: TxWallet;
  deployment: CoreDeployment;
  bond: Bond;
};

const lovelaceOf = (u: UTxO): bigint =>
  BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

export class BondClient {
  readonly deployment: CoreDeployment;
  readonly bond: Bond;
  private readonly provider: BondraProvider;
  private readonly wallet: TxWallet;
  private readonly builder: TxBuilder;

  constructor(input: BondClientInput) {
    this.provider = input.provider;
    this.wallet = input.wallet;
    this.deployment = input.deployment;
    this.bond = input.bond;
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** Apply a bond config over a core deployment (dependency order inside). */
  static apply(deployment: CoreDeployment, config: BondConfig): Bond {
    return applyBond(deployment, config);
  }

  private async signAndBuild(parts: Parameters<TxBuilder["build"]>[0]): Promise<BuiltTx> {
    return this.builder.build(parts, { payer: this.wallet });
  }

  private keyHash(address: string): string {
    const { pubKeyHash } = deserializeAddress(address);
    if (!pubKeyHash) throw new Error("wallet address has no payment key");
    return pubKeyHash;
  }

  /** The vault UTxO at the vault address (must carry this vault's NFT). */
  async vaultUtxo(vaultNftNameHex?: string): Promise<UTxO | undefined> {
    const name = vaultNftNameHex ?? this.bond.config.vaultNftName;
    const unit = this.bond.vaultNftCs + name;
    const utxos = await this.provider.fetchAddressUTxOs(vaultAddress(this.bond), unit);
    return utxos[0];
  }

  /** Mint a vault NFT into a newly funded vault UTxO (§3.1). */
  async createVault(vaultAda: bigint, vaultNftNameHex?: string): Promise<BuiltTx> {
    const bond: Bond = vaultNftNameHex
      ? { ...this.bond, config: { ...this.bond.config, vaultNftName: vaultNftNameHex } }
      : this.bond;
    return this.signAndBuild(
      createVaultParts({ deployment: this.deployment, bond, vaultAda }),
    );
  }

  /** Permissionless vault top-up (§3.1): vault gains `amount` lovelace. */
  async topUpVault(vault: UTxO, amount: bigint): Promise<BuiltTx> {
    return this.signAndBuild(
      vaultTopUpParts({ deployment: this.deployment, bond: this.bond, vault, amount }),
    );
  }

  /**
   * Registry insert (§4.1): cover the greatest key below this bond's
   * policy. `covering`/`coveringNode` are tracked by the caller across
   * inserts (see the e2e `applyRegistered` helper).
   */
  async register(covering: UTxO, coveringNode: RegistryNode): Promise<BuiltTx> {
    return this.signAndBuild(
      registerParts({ deployment: this.deployment, bond: this.bond, covering, coveringNode }),
    );
  }

  /**
   * Unit deposit (§4.2): principal → vault, certificate step 0 → the
   * depositor's PLB address. `start` must be a slot start (the upper
   * validity bound); defaults to ~30s ahead, slot-aligned.
   */
  async deposit(
    node: UTxO,
    vault: UTxO,
    opts: { start?: number; depositorStakeHash?: string } = {},
  ): Promise<BuiltTx> {
    const now = await chainTime(this.provider);
    const start = opts.start ?? slotStart(this.builder, now + 30_000);
    const stake =
      opts.depositorStakeHash ?? this.keyHash(await this.wallet.getChangeAddress());
    return this.signAndBuild(
      bondDepositParts({
        deployment: this.deployment,
        bond: this.bond,
        node,
        vault,
        depositorStakeHash: stake,
        start,
      }),
    );
  }

  /** Plain transfer / owner change (§4.3). */
  async transfer(
    node: UTxO,
    certificate: UTxO,
    recipientPlbAddress: string,
    outputDatum: CertificateDatum,
    holderStakeHash: string,
  ): Promise<BuiltTx> {
    return this.signAndBuild(
      transferParts({
        deployment: this.deployment,
        bond: this.bond,
        node,
        certificate,
        recipientAddress: recipientPlbAddress,
        outputDatum,
        holderStakeHash,
      }),
    );
  }

  /** Self-transfer opt-in/revoke (§4.4): commit (or revoke with null). */
  async authorize(
    node: UTxO,
    certificate: UTxO,
    datum: CertificateDatum,
    commit: CertificateDatum["commit"],
    holderStakeHash: string,
  ): Promise<BuiltTx> {
    return this.signAndBuild(
      authorizeParts({
        deployment: this.deployment,
        bond: this.bond,
        node,
        certificate,
        datum,
        commit,
        holderStakeHash,
      }),
    );
  }

  /** Owner-signed coupon claim (§4.5): advance step, mint `cNt(amount_k)`. */
  async claim(
    node: UTxO,
    certificate: UTxO,
    step: number,
    datum: CertificateDatum,
    couponAddress: string,
    holderStakeHash: string,
    opts: { validFrom?: number } = {},
  ): Promise<BuiltTx> {
    const validFrom =
      opts.validFrom ?? slotStart(this.builder, datum.start + step * this.bond.config.interval);
    return this.signAndBuild(
      claimOwnerParts({
        deployment: this.deployment,
        bond: this.bond,
        node,
        certificate,
        step,
        datum,
        couponAddress,
        holderStakeHash,
        validFrom,
      }),
    );
  }

  /** Burn-to-pay redemption (§4.6): burn coupons, vault pays its amounts. */
  async redeem(
    vault: UTxO,
    coupons: UTxO[],
    payouts: { address: string; amount: bigint }[],
  ): Promise<BuiltTx> {
    return this.signAndBuild(
      redeemParts({ deployment: this.deployment, bond: this.bond, vault, coupons, payouts }),
    );
  }

  /** Owner-signed graduation (§4.7): retire cert, mint principal coupon. */
  async graduate(
    node: UTxO,
    certificate: UTxO,
    step: number,
    couponAddress: string,
    holderStakeHash: string,
    opts: { validFrom?: number; start?: number } = {},
  ): Promise<BuiltTx> {
    const validFrom =
      opts.validFrom ??
      slotStart(this.builder, (opts.start ?? 0) + step * this.bond.config.interval);
    return this.signAndBuild(
      graduateOwnerParts({
        deployment: this.deployment,
        bond: this.bond,
        node,
        certificate,
        step,
        couponAddress,
        holderStakeHash,
        validFrom,
      }),
    );
  }

  /** Lovelace held by the (first) vault UTxO. */
  async vaultBalance(): Promise<bigint> {
    const vault = await this.vaultUtxo();
    return vault ? lovelaceOf(vault) : 0n;
  }

  /** PLB address for a stake hash under this deployment. */
  plbFor(stakeHash: string): string {
    return plbAddress(this.deployment, stakeHash);
  }
}
