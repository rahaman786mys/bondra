import {
  BlockfrostProvider,
  BrowserWallet,
  customNetwork,
  deserializeAddress,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";
import { createKoiosProvider } from "bondra-off-chain";
import {
  chainTime,
  decodeDeskDatum,
  decodeSettings,
  findSettingsUtxo,
  LoanDesk,
  LoanDeskContract,
  ProtocolSettings,
  type BondraProvider,
  type LoanEscrowDatum,
  type ProtocolSettingsValue,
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

export function makeProvider(dep: DeploymentFile): BondraProvider {
  if (dep.provider.kind === "yaci") {
    return new YaciProvider(dep.provider.url, dep.provider.adminUrl);
  }
  if (dep.provider.kind === "koios") {
    // Koios rejects Mesh's axios client; the library wraps it with fetch.
    return createKoiosProvider(dep.provider.url);
  }
  // Mesh treats a path or URL as a custom endpoint (no project_id header): the
  // Vite server proxy adds the Blockfrost key server-side, so the browser
  // never holds it. A bare projectId is still accepted for legacy deployments.
  const endpoint = dep.provider.baseUrl ?? dep.provider.projectId;
  if (!endpoint) {
    throw new Error("blockfrost deployment needs a baseUrl (e.g. /blockfrost) or a projectId");
  }
  return new BlockfrostProvider(endpoint);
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
  readonly provider: BondraProvider;
  readonly deployment: DeploymentFile;
  readonly network: NetworkInput;
  readonly settings: ProtocolSettings;
  readonly desk: LoanDeskContract;
  readonly loan: LoanDesk;

  private constructor(
    wallet: BrowserWallet,
    provider: BondraProvider,
    network: NetworkInput,
    deployment: DeploymentFile,
  ) {
    this.wallet = wallet;
    this.provider = provider;
    this.network = network;
    this.deployment = deployment;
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
    const provider = makeProvider(deployment);
    const network = await makeNetwork(deployment, provider);
    return new LiveSession(wallet, provider, network, deployment);
  }

  async snapshot(): Promise<LiveSnapshot> {
    const address = await this.wallet.getChangeAddress();
    const [settings, pool, escrows, utxos, networkId] = await Promise.all([
      this.settings.read(),
      this.loan.poolBalance(),
      this.loan.escrows(),
      this.provider.fetchAddressUTxOs(address),
      this.wallet.getNetworkId(),
    ]);
    const walletBalance = utxos.reduce(
      (acc, u) => acc + BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"),
      0n,
    );
    return {
      settings,
      pool,
      escrows: escrows.map((e) => ({
        utxo: { txHash: e.utxo.input.txHash, outputIndex: e.utxo.input.outputIndex },
        datum: e.datum,
      })),
      walletBalance,
      address,
      keyHash: deserializeAddress(address).pubKeyHash ?? "",
      networkId,
    };
  }

  /** Sign and submit a BuiltTx, returning its hash. */
  async submit(built: { sign: () => Promise<unknown>; submit: () => Promise<unknown>; txHash: string }): Promise<string> {
    await built.sign();
    await built.submit();
    return built.txHash;
  }

  async fundPool(adaAmount: number): Promise<string> {
    const built = await this.loan.fundPool(BigInt(Math.round(adaAmount * 1_000_000)));
    return this.submit(built);
  }

  /**
   * Open a loan and remember the note's one-shot parameterisation (the seed
   * UTxO is unrecoverable from chain later, so closing requires it). The same
   * seed is handed to the builder — deriving the policy from one UTxO and
   * spending another would mint a note that can never burn.
   */
  async openLoan(params: { tokenName: string; collateralAda: number; principalAda: number }): Promise<string> {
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
    const txHash = await this.submit(built);
    // Key by the full asset unit: two loans can share a label, never a unit.
    rememberNote(notePolicyId + tokenHex, {
      noteScript,
      notePolicyId,
      tokenHex,
      tokenName: params.tokenName,
      txHash,
    });
    return txHash;
  }

  private requireNote(tokenName: string, tokenHex?: string) {
    const note = loadNote(tokenName, tokenHex);
    if (!note) {
      throw new Error(
        `This browser does not hold the note's parameterisation for "${tokenName}". ` +
          "Open the loan from this browser, so it can be closed here.",
      );
    }
    return note;
  }

  /** The loan label under which this browser stored a note, by its token hex. */
  labelForTokenHex(tokenHex: string): string | undefined {
    for (const note of Object.values(loadAllNotes())) {
      if (note.tokenHex === tokenHex) return note.tokenName;
    }
    return undefined;
  }

  async repay(tokenName: string, tokenHexArg?: string): Promise<string> {
    const tokenHex = tokenHexArg ?? toHex(tokenName);
    const note = this.requireNote(tokenName, tokenHex);
    const escrow = await this.loan.escrowForUnit(note.notePolicyId + tokenHex);
    if (!escrow) throw new Error(`No open escrow named ${tokenName}.`);
    const built = await this.loan.repayLoan({
      escrowUtxo: escrow.utxo,
      datum: escrow.datum,
      noteScript: note.noteScript,
      notePolicyId: note.notePolicyId,
    });
    return this.submit(built);
  }

  async liquidate(tokenName: string, tokenHexArg?: string): Promise<string> {
    const tokenHex = tokenHexArg ?? toHex(tokenName);
    const note = this.requireNote(tokenName, tokenHex);
    const escrow = await this.loan.escrowForUnit(note.notePolicyId + tokenHex);
    if (!escrow) throw new Error(`No open escrow named ${tokenName}.`);
    const built = await this.loan.liquidateLoan({
      escrowUtxo: escrow.utxo,
      datum: escrow.datum,
      noteScript: note.noteScript,
      notePolicyId: note.notePolicyId,
    });
    return this.submit(built);
  }

  /** Propose a full settings value, wait out the delay, then apply it. */
  async setSettings(value: ProtocolSettingsValue): Promise<{ proposeTx: string; applyTx: string }> {
    const propose = await this.settings.proposeSettings(value);
    const proposeTx = await this.submit(propose.built);
    // Wait until the chain's own clock passes the apply gate.
    for (let i = 0; i < 120; i++) {
      const t = await chainTime(this.provider);
      if (t >= propose.applyAfter) break;
      await sleep(2_000);
    }
    const applyBuilt = await this.settings.apply();
    const applyTx = await this.submit(applyBuilt);
    return { proposeTx, applyTx };
  }

  async setPaused(paused: boolean): Promise<{ proposeTx: string; applyTx: string }> {
    const state = await this.settings.read();
    const { paused: _p, pending: _pend, ...rates } = state;
    return this.setSettings({ ...rates, paused });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function toHex(label: string): string {
  const hex = Array.from(new TextEncoder().encode(label))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (hex.length > 64) throw new Error("token name exceeds 32 bytes");
  return hex;
}

export function unitFor(tokenHex: string): string {
  const note = Object.values(loadAllNotes()).find((n) => n.tokenHex === tokenHex);
  return note ? note.notePolicyId + tokenHex : tokenHex;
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

/** A stored note by label, disambiguated by token hex when two loans share a name. */
export function loadNote(tokenName: string, tokenHex?: string): StoredNote | undefined {
  const notes = Object.values(loadAllNotes());
  if (tokenHex !== undefined) return notes.find((n) => n.tokenHex === tokenHex);
  return notes.find((n) => n.tokenName === tokenName);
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

const lovelaceOf = (u: { output: { amount: { unit: string; quantity: string }[] } }): bigint =>
  BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");

/** Read the Settings datum, pool and escrows straight from the chain. */
export async function readOnlyPreprod(
  provider: BondraProvider,
  settings: SettingsRef,
  deskAddress: string,
): Promise<ReadOnlyState> {
  const settingsUtxo = await findSettingsUtxo(provider, settings);
  if (!settingsUtxo || settingsUtxo.output.plutusData === undefined) {
    throw new Error("Settings UTxO not found on this deployment.");
  }
  const decoded = decodeSettings(settingsUtxo.output.plutusData);
  const utxos = await provider.fetchAddressUTxOs(deskAddress);
  let pool = 0n;
  const escrows: ReadOnlyState["escrows"] = [];
  for (const utxo of utxos) {
    if (utxo.output.plutusData === undefined) continue;
    const datum = decodeDeskDatum(utxo.output.plutusData);
    if (datum === null) {
      pool += lovelaceOf(utxo);
    } else {
      escrows.push({
        ref: { txHash: utxo.input.txHash, outputIndex: utxo.input.outputIndex },
        datum,
      });
    }
  }
  return {
    state: decoded.state,
    settingsUtxo: { txHash: settingsUtxo.input.txHash, outputIndex: settingsUtxo.input.outputIndex },
    pool,
    escrows,
    settingsAddress: settings.address,
    deskAddress,
  };
}
