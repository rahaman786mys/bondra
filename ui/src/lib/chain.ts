import {
  BlockfrostProvider,
  BrowserWallet,
  customNetwork,
  deserializeAddress,
  type KoiosProvider,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";
import { createKoiosProvider } from "bondra-off-chain";
import {
  chainTime,
  decodeSettings,
  findSettingsUtxo,
  LoanDesk,
  LoanDeskContract,
  ProtocolSettings,
  tryDecodeDeskDatum,
  type BondraProvider,
  type LoanEscrowDatum,
  type SettingsDeployment,
  type SettingsRef,
  type SettingsState,
} from "bondra-off-chain";

// Live mode. Reads the real chain through the same off-chain builders the CLI
// and devnet integration tests use (bondra-off-chain), and builds the same
// transactions the validator enforces. The deployment file (served at
// /deployment.json — see public/deployment.example.json) says which network
// and which Settings instance this site is bound to. Without it the UI runs
// in clearly-labelled demo mode.

export type DeploymentFile = {
  /** "preview" | "preprod" | "mainnet" | "devnet" (a local Yaci node). */
  network: string;
  provider:
    | { kind: "blockfrost"; baseUrl?: string; projectId?: string }
    | { kind: "koios"; url: string }
    | { kind: "yaci"; url: string; adminUrl?: string };
  settings: SettingsDeployment;
  /** Bond coupon interval, POSIX ms — must equal the desk script parameter. */
  interval: number;
  /** Optional: bond product display terms (vault config used at deploy). */
  bond?: {
    principal?: number;
    coupons?: number[];
    vaultAda?: number;
  };
};

export async function loadDeployment(): Promise<DeploymentFile | null> {
  try {
    const res = await fetch("/deployment.json", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as DeploymentFile;
    if (!data.settings || !data.provider || !data.network) return null;
    return data;
  } catch {
    return null;
  }
}

type ProviderConnection =
  | { kind: "koios"; provider: KoiosProvider }
  | { kind: "yaci" | "blockfrost"; provider: BondraProvider };

export function makeProvider(dep: DeploymentFile): ProviderConnection {
  if (dep.provider.kind === "yaci") {
    return { kind: "yaci", provider: new YaciProvider(dep.provider.url, dep.provider.adminUrl) };
  }
  if (dep.provider.kind === "koios") {
    // Koios rejects Mesh's axios client; the library wraps it with fetch.
    return { kind: "koios", provider: createKoiosProvider(dep.provider.url) };
  }
  // Mesh treats a path or URL as a custom endpoint (no project_id header): the
  // Vite server proxy adds the Blockfrost key server-side, so the browser
  // never holds it. A bare projectId is still accepted for legacy deployments.
  const endpoint = dep.provider.baseUrl ?? dep.provider.projectId;
  if (!endpoint) {
    throw new Error("blockfrost deployment needs a baseUrl (e.g. /blockfrost) or a projectId");
  }
  return { kind: "blockfrost", provider: new BlockfrostProvider(endpoint) };
}

export async function makeNetwork(dep: DeploymentFile, provider: BondraProvider): Promise<NetworkInput> {
  if (dep.provider.kind === "yaci") {
    // Mirror resolveNetwork in off-chain/src/node.ts: derive the devnet's
    // slot clock from genesis + the latest block (Yaci Store serves 1 s
    // slots; the admin API's genesis endpoint may be absent).
    let slotLengthMs = 1000;
    let epochLength = 432000;
    let magic: number | undefined;
    try {
      const genesis = await provider.get("genesis");
      if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
      if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
      if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
    } catch {
      /* keep defaults */
    }
    const block = await provider.get("blocks/latest");
    const slot = Number(block?.slot);
    const time = Number(block?.time);
    if (!Number.isFinite(slot) || !Number.isFinite(time)) {
      throw new Error("The devnet returned no latest block to derive its slot timing");
    }
    return customNetwork({
      name: "devnet",
      magic,
      systemStart: time * 1000 - slot * slotLengthMs,
      slotLengthMs,
      epochLength,
    } as never);
  }
  return dep.network as NetworkInput;
}

/** Wallet extensions announced by the browser (CIP-30). */
export function availableWallets(): { id: string; name: string; icon?: string }[] {
  const cardano = (globalThis as { cardano?: Record<string, { name?: string; icon?: string; enable?: unknown }> }).cardano;
  if (!cardano) return [];
  return Object.entries(cardano)
    .filter(([id, api]) => typeof api?.enable === "function" && id !== "__proto__")
    .map(([id, api]) => ({ id, name: api.name ?? id, icon: api.icon }));
}

export type LiveSnapshot = {
  settings: SettingsState;
  settingsTxHash: string;
  chainNow: number | null;
  pool: bigint;
  escrows: { utxo: { txHash: string; outputIndex: number }; datum: LoanEscrowDatum }[];
  walletBalance: bigint;
  address: string;
  /** The wallet's payment key hash, to match against escrow borrowers. */
  keyHash: string;
  networkId: number;
};

/** A connected browser wallet plus the Bondra desk bound to a deployment. */
export class LiveSession {
  readonly wallet: BrowserWallet;
  readonly deployment: DeploymentFile;
  readonly network: NetworkInput;
  readonly settings: ProtocolSettings;
  readonly desk: LoanDeskContract;
  readonly loan: LoanDesk;

  private constructor(
    wallet: BrowserWallet,
    private readonly connection: ProviderConnection,
    network: NetworkInput,
    deployment: DeploymentFile,
  ) {
    this.wallet = wallet;
    this.network = network;
    this.deployment = deployment;
    const { provider } = connection;
    const input = { provider, wallet, network };
    this.settings = new ProtocolSettings({ ...input, deployment: deployment.settings });
    this.desk = new LoanDeskContract({
      provider,
      network,
      settings: this.settings.ref,
      interval: deployment.interval,
    });
    this.loan = new LoanDesk({
      provider,
      network,
      wallet,
      desk: this.desk,
      interval: deployment.interval,
    });
  }

  static async connect(walletName: string, deployment: DeploymentFile): Promise<LiveSession> {
    const wallet = await BrowserWallet.enable(walletName);
    const connection = makeProvider(deployment);
    const network = await makeNetwork(deployment, connection.provider);
    return new LiveSession(wallet, connection, network, deployment);
  }

  async snapshot(): Promise<LiveSnapshot> {
    const address = await this.wallet.getChangeAddress();
    const deskAddress = this.desk.getDeskScripts().deskAddress;
    const reads = [
      this.settings.fetch(),
      readDesk(this.connection, deskAddress),
      readAddress(this.connection, address),
      this.wallet.getNetworkId(),
    ] as const;
    const [{ state: settings, utxo }, desk, walletUtxos, networkId] = await Promise.all(reads).catch(async (cause) => {
      // A retry must wait for the rest of this snapshot's outstanding reads.
      await Promise.allSettled(reads);
      throw cause;
    });
    const now = settings.pending ? await chainTime(this.connection.provider).catch(() => NaN) : NaN;
    return {
      ...desk,
      settings,
      settingsTxHash: utxo.input.txHash,
      chainNow: Number.isFinite(now) ? now : null,
      walletBalance: walletUtxos.reduce((total, u) => total + u.lovelace, 0n),
      address,
      keyHash: deserializeAddress(address).pubKeyHash ?? "",
      networkId,
    };
  }

  /** Sign and submit a BuiltTx, returning its hash. */
  async submit(
    built: { sign: () => Promise<unknown>; submit: () => Promise<unknown>; txHash: string },
    canSubmit?: () => boolean,
  ): Promise<string> {
    if (canSubmit && !canSubmit()) throw new Error("Retry Preprod before submitting with this wallet.");
    await built.sign();
    if (canSubmit && !canSubmit()) throw new Error("Retry Preprod before submitting with this wallet.");
    await built.submit();
    return built.txHash;
  }

  async waitForInclusion(hash: string, isCurrent: () => boolean): Promise<"included" | "invalid" | null> {
    if (!hash) return null;
    const deadline = Date.now() + 20_000;
    while (isCurrent() && Date.now() < deadline) {
      const lookup = this.connection.provider.fetchTxInfo(hash).catch(() => null);
      let timer: number | undefined;
      const timeout = new Promise<null>((resolve) => {
        timer = window.setTimeout(() => resolve(null), deadline - Date.now());
      });
      const tx = await Promise.race([lookup, timeout]);
      window.clearTimeout(timer);
      if (!isCurrent()) return null;
      if (tx?.hash === hash && tx.block) return tx.validContract === false ? "invalid" : "included";
      const delay = Math.min(2_000, deadline - Date.now());
      if (delay > 0) await new Promise((resolve) => window.setTimeout(resolve, delay));
    }
    return null;
  }

  async fundPool(adaAmount: number, canSubmit?: () => boolean): Promise<string> {
    const built = await this.loan.fundPool(BigInt(Math.round(adaAmount * 1_000_000)));
    return this.submit(built, canSubmit);
  }

  /**
   * Open a loan and remember the note's one-shot parameterisation (the seed
   * UTxO is unrecoverable from chain later, so closing requires it). The same
   * seed is handed to the builder — deriving the policy from one UTxO and
   * spending another would mint a note that can never burn.
   */
  async openLoan(params: { tokenName: string; collateralAda: number; principalAda: number }, canSubmit?: () => boolean): Promise<string> {
    const { utxos } = await this.desk.txBuilder.readPayer(this.wallet);
    const seed = utxos[0];
    if (!seed) throw new Error("Wallet has no UTxOs to seed the note policy.");
    const seedRef = { txHash: seed.txHash, outputIndex: seed.outputIndex };
    const tokenHex = toHex(params.tokenName);
    const { noteScript, notePolicyId } = this.desk.getNoteScripts(tokenHex, seedRef);
    const state = await this.settings.read();
    const built = await this.loan.openLoan({
      tokenName: params.tokenName,
      collateral: BigInt(Math.round(params.collateralAda * 1_000_000)),
      principal: BigInt(Math.round(params.principalAda * 1_000_000)),
      seed: seedRef,
      settings: state,
    });
    // Save before broadcasting so a storage failure cannot strand a live note.
    if (canSubmit && !canSubmit()) throw new Error("Retry Preprod before submitting with this wallet.");
    rememberNote(notePolicyId + tokenHex, {
      noteScript,
      notePolicyId,
      tokenHex,
      tokenName: params.tokenName,
      txHash: built.txHash,
    });
    return this.submit(built, canSubmit);
  }

  private requireNote(unit: string) {
    const note = loadAllNotes()[unit];
    if (!note) {
      throw new Error(
        "This browser has no saved parameters for this loan note. Use the browser " +
          "profile that opened the loan, or recover the note parameters with the CLI.",
      );
    }
    return note;
  }

  /** True when this browser holds the parameters for this exact note unit. */
  hasNoteForUnit(unit: string): boolean {
    return loadAllNotes()[unit] !== undefined;
  }

  /** The label saved at open time for this exact unit (display only). */
  labelForUnit(unit: string): string | undefined {
    return loadAllNotes()[unit]?.tokenName;
  }

  async repay(unit: string, canSubmit?: () => boolean): Promise<string> {
    const note = this.requireNote(unit);
    const address = await this.wallet.getChangeAddress();
    if (!(await this.loan.noteUtxoAt(address, unit))) {
      throw new Error("The connected wallet does not hold this loan note.");
    }
    const escrow = await this.loan.escrowForUnit(unit);
    if (!escrow) throw new Error("No open escrow for this loan note.");
    const built = await this.loan.repayLoan({
      escrowUtxo: escrow.utxo,
      datum: escrow.datum,
      noteScript: note.noteScript,
      notePolicyId: note.notePolicyId,
    });
    return this.submit(built, canSubmit);
  }

  async liquidate(unit: string, canSubmit?: () => boolean): Promise<string> {
    const note = this.requireNote(unit);
    const address = await this.wallet.getChangeAddress();
    if (!(await this.loan.noteUtxoAt(address, unit))) {
      throw new Error("The connected wallet does not hold this loan note.");
    }
    const escrow = await this.loan.escrowForUnit(unit);
    if (!escrow) throw new Error("No open escrow for this loan note.");
    const built = await this.loan.liquidateLoan({
      escrowUtxo: escrow.utxo,
      datum: escrow.datum,
      noteScript: note.noteScript,
      notePolicyId: note.notePolicyId,
    });
    return this.submit(built, canSubmit);
  }
}

export function toHex(label: string): string {
  const hex = Array.from(new TextEncoder().encode(label))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (hex.length > 64) throw new Error("token name exceeds 32 bytes");
  return hex;
}

type StoredNote = {
  noteScript: string;
  notePolicyId: string;
  tokenHex: string;
  /** The human label used at open time (legacy records used it as the key). */
  tokenName: string;
  txHash?: string;
};

const NOTES_KEY = "bondra.notes.v1";

/**
 * Notes are keyed by the full asset unit (policy id + token hex). Keying by
 * the label let a second loan with the same name overwrite the first record,
 * which made the first loan impossible to close in this browser.
 */
function loadAllNotes(): Record<string, StoredNote> {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTES_KEY) ?? "{}") as Record<
      string,
      Partial<StoredNote> & { tokenName?: string }
    >;
    const notes: Record<string, StoredNote> = {};
    for (const [key, note] of Object.entries(raw)) {
      if (!note.notePolicyId || !note.tokenHex || !note.noteScript) continue;
      // Legacy records were keyed by the label and had no tokenName.
      const tokenName = note.tokenName ?? key;
      notes[note.notePolicyId + note.tokenHex] = {
        noteScript: note.noteScript,
        notePolicyId: note.notePolicyId,
        tokenHex: note.tokenHex,
        tokenName,
        txHash: note.txHash,
      };
    }
    return notes;
  } catch {
    return {};
  }
}

function rememberNote(unit: string, note: StoredNote): void {
  const all = loadAllNotes();
  all[unit] = note;
  localStorage.setItem(NOTES_KEY, JSON.stringify(all));
}

/** A stored note by its exact unit (policy id + token hex). */
export function loadNote(unit: string): StoredNote | undefined {
  return loadAllNotes()[unit];
}

/** Read-only preprod state: no wallet, no signing. */
export type ReadOnlyState = {
  state: SettingsState;
  settingsUtxo: { txHash: string; outputIndex: number };
  pool: bigint;
  escrows: { ref: { txHash: string; outputIndex: number }; datum: LoanEscrowDatum }[];
  settingsAddress: string;
  deskAddress: string;
};

type AddressOutput = {
  txHash: string;
  outputIndex: number;
  lovelace: bigint;
  datum?: string | null;
};

type KoiosAddress = {
  utxo_set: { tx_hash: string; tx_index: number; value: string; inline_datum?: { bytes: string } | null }[];
};

type AddressPage = {
  tx_hash: string;
  output_index: number;
  amount: { unit: string; quantity: string | number }[];
  inline_datum?: string | null;
}[];

/** Read only the fields the desk displays. Mesh's fetchAddressUTxOs returns [] on errors. */
async function readAddress({ kind, provider }: ProviderConnection, address: string): Promise<AddressOutput[]> {
  // The UI and off-chain package can bundle distinct copies of the Mesh classes.
  if (kind === "koios") {
    const rows: KoiosAddress[] = await provider.post("address_info", { _addresses: [address] });
    return rows.flatMap(({ utxo_set }) => utxo_set.map((row) => ({
      txHash: row.tx_hash,
      outputIndex: row.tx_index,
      lovelace: BigInt(row.value),
      datum: row.inline_datum?.bytes,
    })));
  }

  const outputs: AddressOutput[] = [];
  for (let page = 1; ; page++) {
    let rows: AddressPage;
    try {
      rows = await provider.get(`addresses/${address}/utxos?page=${page}`);
    } catch (cause) {
      // The Blockfrost-compatible API can return 404 for an unused address.
      if (page === 1 && typeof cause === "string" && /^\{.*"status":404[},]/s.test(cause)) return [];
      throw cause;
    }
    for (const row of rows) {
      outputs.push({
        txHash: row.tx_hash,
        outputIndex: row.output_index,
        lovelace: BigInt(row.amount.find((asset) => asset.unit === "lovelace")?.quantity ?? "0"),
        datum: row.inline_datum,
      });
    }
    if (rows.length < 100) return outputs;
  }
}

async function readDesk(connection: ProviderConnection, address: string): Promise<Pick<LiveSnapshot, "pool" | "escrows">> {
  const utxos = await readAddress(connection, address);
  let pool = 0n;
  const escrows: LiveSnapshot["escrows"] = [];
  for (const utxo of utxos) {
    const datum = tryDecodeDeskDatum(utxo.datum);
    if (datum === undefined) continue;
    if (datum === null) pool += utxo.lovelace;
    else escrows.push({ utxo: { txHash: utxo.txHash, outputIndex: utxo.outputIndex }, datum });
  }
  return { pool, escrows };
}

/** Read the Settings datum, pool and escrows straight from the chain. */
export async function readOnlyPreprod(
  connection: ProviderConnection,
  settings: SettingsRef,
  deskAddress: string,
): Promise<ReadOnlyState> {
  const [settingsUtxo, desk] = await Promise.all([
    findSettingsUtxo(connection.provider, settings),
    readDesk(connection, deskAddress),
  ]);
  if (!settingsUtxo || settingsUtxo.output.plutusData === undefined) {
    throw new Error("Settings UTxO not found on this deployment.");
  }
  const decoded = decodeSettings(settingsUtxo.output.plutusData);
  return {
    state: decoded.state,
    settingsUtxo: { txHash: settingsUtxo.input.txHash, outputIndex: settingsUtxo.input.outputIndex },
    pool: desk.pool,
    escrows: desk.escrows.map(({ utxo: ref, datum }) => ({ ref, datum })),
    settingsAddress: settings.address,
    deskAddress,
  };
}
