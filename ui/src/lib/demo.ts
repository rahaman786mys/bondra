import { useSyncExternalStore } from "react";

// Demo engine — a faithful, fully interactive simulation of the Bondra
// protocol for the pitch UI. It follows the same economics the on-chain code
// enforces (fixed principal per unit, per-step coupons whose amounts are
// baked, burn-to-pay redemption, principal coupon only at maturity, LTV bound
// at open, linear per-step interest on loans). It is clearly labelled
// SIMULATED in the interface; live mode (./chain.ts) reads the real chain.
//
// Persisted to localStorage so a refresh mid-demo never loses state.

export type Persona = "you" | "buyer";

export type DemoBond = {
  id: string;
  /** Lovelace principal per unit. */
  principal: number;
  /** Coupon lovelace per step; length is the maturity step N. */
  coupons: number[];
  /** POSIX ms of deposit (step 0). */
  startedAt: number;
  /** Steps already advanced by a claim (0 = none claimed yet). */
  claimed: number;
  /** Coupon tokens currently held (claimable via redeem). */
  held: { amount: number; step: number }[];
  /** Coupons redeemed (count). */
  redeemed: number;
  holder: Persona | "desk";
  graduated: boolean;
  /** Principal coupon token held after graduation. */
  principalHeld: boolean;
  principalRedeemed: boolean;
  ownerLabel?: string;
};

export type DemoLoan = {
  id: string;
  tokenName: string;
  collateral: number;
  principal: number;
  openedAt: number;
  repaidAt?: number;
  liquidatedAt?: number;
  borrower: Persona | "desk";
  ownerLabel?: string;
};

export type DemoProposal = {
  value: DemoParams;
  proposedAt: number;
  applyAfter: number;
};

export type DemoParams = {
  paused: boolean;
  interestBpsPerStep: number;
  maxLtvBps: number;
  loanTermSteps: number;
};

export type DemoTx = {
  id: string;
  at: number;
  kind: string;
  detail: string;
};

export type DemoState = {
  params: DemoParams;
  pending: DemoProposal | null;
  pool: number;
  /** ADA escrowed in bond vaults (coupon reserve + deposited principal). */
  bondVault: number;
  /** Demo cadence: one coupon step every `stepMs`. Production bonds use
   *  contractual intervals (e.g. 30 days); the pitch uses 15 s so the whole
   *  lifecycle is watchable. */
  stepMs: number;
  bonds: DemoBond[];
  loans: DemoLoan[];
  txs: DemoTx[];
  persona: Persona;
  balance: number;
};

export const UNIT_PRINCIPAL = 100_000_000; // 100 ADA per bond unit
export const COUPON_PER_STEP = 2_500_000; //   2.50 ADA per step
export const BOND_STEPS = 4; //               4 coupon steps, then maturity

const KEY = "bondra.demo.v3";
const now = () => Date.now();

function seeded(): DemoState {
  const t = now();
  const hour = 3_600_000;
  return {
    params: { paused: false, interestBpsPerStep: 100, maxLtvBps: 5000, loanTermSteps: 4 },
    pending: null,
    pool: 42_000 * 1_000_000,
    bondVault: 250_000 * 1_000_000,
    stepMs: 15_000,
    bonds: [
      {
        id: "bond-7f3a",
        principal: UNIT_PRINCIPAL,
        coupons: Array(BOND_STEPS).fill(COUPON_PER_STEP),
        startedAt: t - 2 * hour,
        claimed: 0,
        held: [],
        redeemed: 0,
        holder: "desk",
        graduated: false,
        principalHeld: false,
        principalRedeemed: false,
        ownerLabel: "0x4f2a…8c1d",
      },
      {
        id: "bond-b91c",
        principal: UNIT_PRINCIPAL,
        coupons: Array(BOND_STEPS).fill(COUPON_PER_STEP),
        startedAt: t - 5 * hour,
        claimed: 0,
        held: [],
        redeemed: 0,
        holder: "desk",
        graduated: false,
        principalHeld: false,
        principalRedeemed: false,
        ownerLabel: "0x9c41…2b7e",
      },
    ],
    loans: [
      {
        id: "loan-idx-01",
        tokenName: "loan-4f2a",
        collateral: 300 * 1_000_000,
        principal: 100 * 1_000_000,
        openedAt: t - 2 * hour,
        borrower: "desk",
        ownerLabel: "0x4f2a…8c1d",
      },
    ],
    txs: [
      { id: "tx-3", at: t - 25 * 60_000, kind: "Deposit", detail: "1 unit · 100.00 ADA · certificate minted" },
      { id: "tx-2", at: t - 2 * hour, kind: "Loan open", detail: "100.00 ADA against 300.00 ADA collateral" },
      { id: "tx-1", at: t - 5 * hour, kind: "Settings", detail: "interest 1.00%/step · LTV 50.00% · term 4 steps" },
    ],
    persona: "you",
    balance: 12_500 * 1_000_000,
  };
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seeded();
    const parsed = JSON.parse(raw) as DemoState;
    if (!parsed.params || !Array.isArray(parsed.bonds)) return seeded();
    return { ...seeded(), ...parsed };
  } catch {
    return seeded();
  }
}

class DemoStore {
  private state: DemoState;
  private listeners = new Set<() => void>();

  constructor() {
    this.state = typeof localStorage === "undefined" ? seeded() : load();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): DemoState => this.state;

  private set(update: (s: DemoState) => DemoState): void {
    this.state = update(this.state);
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* storage full / private mode: keep in memory */
    }
    for (const fn of this.listeners) fn();
  }

  private log(s: DemoState, kind: string, detail: string): DemoState {
    return {
      ...s,
      txs: [{ id: `tx-${Math.random().toString(36).slice(2, 8)}`, at: now(), kind, detail }, ...s.txs].slice(0, 40),
    };
  }

  reset = (): void => {
    this.set(() => seeded());
  };

  setPersona = (persona: Persona): void => {
    this.set((s) => ({ ...s, persona }));
  };

  fundPool = (lovelace: number): void => {
    this.set((s) => {
      const s1 = { ...s, pool: s.pool + lovelace, balance: s.balance - lovelace };
      return this.log(s1, "Pool funding", `+${(lovelace / 1e6).toFixed(2)} ADA added to the lending pool`);
    });
  };

  depositBond = (units: number): { ok: boolean; error?: string } => {
    const cost = units * UNIT_PRINCIPAL;
    if (cost > this.state.balance) return { ok: false, error: "Insufficient demo balance." };
    this.set((s) => {
      const t = now();
      const fresh: DemoBond[] = [];
      for (let i = 0; i < units; i++) {
        fresh.push({
          id: `bond-${Math.random().toString(36).slice(2, 6)}`,
          principal: UNIT_PRINCIPAL,
          coupons: Array(BOND_STEPS).fill(COUPON_PER_STEP),
          startedAt: t,
          claimed: 0,
          held: [],
          redeemed: 0,
          holder: s.persona,
          graduated: false,
          principalHeld: false,
          principalRedeemed: false,
        });
      }
      const s1 = { ...s, bonds: [...fresh, ...s.bonds], balance: s.balance - cost, bondVault: s.bondVault + cost };
      return this.log(
        s1,
        "Deposit",
        `${units} unit${units > 1 ? "s" : ""} · ${((cost) / 1e6).toFixed(2)} ADA · certificate minted (step 0)`,
      );
    });
    return { ok: true };
  };

  /** Advance one due step: mint that step's coupon to the holder. */
  claimNext = (bondId: string): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    if (b.graduated) return { ok: false, error: "Certificate already graduated." };
    const due = dueStep(b, this.state.stepMs, now());
    if (due <= b.claimed) return { ok: false, error: "No coupon is due yet." };
    const step = b.claimed + 1;
    const amount = b.coupons[step - 1] ?? 0;
    this.set((s) => {
      const bonds = s.bonds.map((x) =>
        x.id === bondId
          ? { ...x, claimed: step, held: [...x.held, { amount, step }] }
          : x,
      );
      return this.log({ ...s, bonds }, "Coupon claim", `step ${step} · c${amount / 1e6} minted to holder`);
    });
    return { ok: true };
  };

  /** Burn every held coupon at the vault; exact amounts are paid out. */
  redeemCoupons = (bondId: string): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    if (b.held.length === 0) return { ok: false, error: "No coupon tokens to redeem." };
    const paid = b.held.reduce((a, c) => a + c.amount, 0);
    this.set((s) => {
      const bonds = s.bonds.map((x) =>
        x.id === bondId ? { ...x, held: [], redeemed: x.redeemed + x.held.length } : x,
      );
      return this.log(
        { ...s, bonds, balance: s.balance + paid, bondVault: s.bondVault - paid },
        "Redeem",
        `burned ${b.held.length} coupon${b.held.length > 1 ? "s" : ""} · +${(paid / 1e6).toFixed(2)} ADA`,
      );
    });
    return { ok: true };
  };

  /** Burn one held coupon at the vault (drag it off the certificate). */
  redeemStep = (bondId: string, step: number): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    const coupon = b.held.find((h) => h.step === step);
    if (!coupon) return { ok: false, error: "That coupon is not in your wallet." };
    this.set((s) => {
      const bonds = s.bonds.map((x) =>
        x.id === bondId
          ? { ...x, held: x.held.filter((h) => h.step !== step), redeemed: x.redeemed + 1 }
          : x,
      );
      return this.log(
        { ...s, bonds, balance: s.balance + coupon.amount, bondVault: s.bondVault - coupon.amount },
        "Redeem",
        `burned coupon ${step} at the vault · +${(coupon.amount / 1e6).toFixed(2)} ADA`,
      );
    });
    return { ok: true };
  };

  /** At maturity: retire the certificate into a principal coupon. */
  graduate = (bondId: string): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    if (b.graduated) return { ok: false, error: "Already graduated." };
    if (now() < maturityOf(b, this.state.stepMs)) {
      return { ok: false, error: "Not at maturity yet." };
    }
    this.set((s) => {
      const bonds = s.bonds.map((x) =>
        x.id === bondId ? { ...x, graduated: true, principalHeld: true } : x,
      );
      return this.log(
        { ...s, bonds },
        "Graduate",
        `certificate retired · c${(b.principal / 1e6).toFixed(0)} principal coupon minted`,
      );
    });
    return { ok: true };
  };

  redeemPrincipal = (bondId: string): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    if (!b.principalHeld) return { ok: false, error: "No principal coupon to redeem." };
    this.set((s) => {
      const bonds = s.bonds.map((x) =>
        x.id === bondId ? { ...x, principalHeld: false, principalRedeemed: true } : x,
      );
      return this.log(
        { ...s, bonds, balance: s.balance + b.principal, bondVault: s.bondVault - b.principal },
        "Redeem principal",
        `c${(b.principal / 1e6).toFixed(0)} burned · +${(b.principal / 1e6).toFixed(2)} ADA`,
      );
    });
    return { ok: true };
  };

  transfer = (bondId: string, to: Persona): { ok: boolean; error?: string } => {
    const b = this.state.bonds.find((x) => x.id === bondId);
    if (!b) return { ok: false, error: "Unknown bond." };
    this.set((s) => {
      const bonds = s.bonds.map((x) => (x.id === bondId ? { ...x, holder: to } : x));
      return this.log(
        { ...s, bonds },
        "Transfer",
        `certificate moved to ${to === "buyer" ? "buyer's stake credential" : "your wallet"} — future coupons follow the certificate`,
      );
    });
    return { ok: true };
  };

  openLoan = (collateral: number, principal: number, tokenName: string): { ok: boolean; error?: string } => {
    const s = this.state;
    if (s.params.paused) return { ok: false, error: "Protocol is paused: lending is disabled." };
    if (principal <= 0 || collateral <= 0) return { ok: false, error: "Amounts must be positive." };
    if (principal * 10_000 > collateral * s.params.maxLtvBps) {
      return {
        ok: false,
        error: `LTV exceeds ${(s.params.maxLtvBps / 100).toFixed(0)}% — add collateral or lower principal.`,
      };
    }
    if (principal > s.pool) return { ok: false, error: "The pool does not hold that much liquidity." };
    if (collateral > s.balance) return { ok: false, error: "Insufficient demo balance for collateral." };
    this.set((s0) => {
      const loan: DemoLoan = {
        id: `loan-${Math.random().toString(36).slice(2, 6)}`,
        tokenName,
        collateral,
        principal,
        openedAt: now(),
        borrower: s0.persona,
      };
      const s1 = {
        ...s0,
        pool: s0.pool - principal,
        balance: s0.balance - collateral + principal,
        loans: [loan, ...s0.loans],
      };
      return this.log(
        s1,
        "Loan open",
        `${(principal / 1e6).toFixed(2)} ADA borrowed · ${(collateral / 1e6).toFixed(2)} ADA collateral · note NFT minted`,
      );
    });
    return { ok: true };
  };

  repayLoan = (id: string): { ok: boolean; error?: string } => {
    const s = this.state;
    const loan = s.loans.find((l) => l.id === id);
    if (!loan || loan.repaidAt || loan.liquidatedAt) return { ok: false, error: "Loan is not open." };
    // Pause gates new risk only; repayment is always available.
    const debt = debtOf(loan, s.params, s.stepMs, now());
    if (debt > s.balance + loan.collateral) return { ok: false, error: "Insufficient balance to repay." };
    this.set((s0) => {
      const loans = s0.loans.map((l) => (l.id === id ? { ...l, repaidAt: now() } : l));
      const s1 = {
        ...s0,
        loans,
        pool: s0.pool + debt,
        balance: s0.balance + loan.collateral - debt,
      };
      return this.log(
        s1,
        "Repay",
        `${(debt / 1e6).toFixed(2)} ADA settled to the pool · collateral released`,
      );
    });
    return { ok: true };
  };

  liquidateLoan = (id: string): { ok: boolean; error?: string } => {
    const s = this.state;
    const loan = s.loans.find((l) => l.id === id);
    if (!loan || loan.repaidAt || loan.liquidatedAt) return { ok: false, error: "Loan is not open." };
    const deadline = loan.openedAt + s.params.loanTermSteps * s.stepMs;
    if (now() < deadline + 1) return { ok: false, error: "Deadline has not passed yet." };
    // Pause gates new risk only; liquidation is always available.
    const debt = debtOf(loan, s.params, s.stepMs, now());
    if (debt > loan.collateral) return { ok: false, error: "Debt exceeds the collateral." };
    this.set((s0) => {
      const loans = s0.loans.map((l) => (l.id === id ? { ...l, liquidatedAt: now() } : l));
      // The keeper gets no bounty; the pool takes the debt from the collateral
      // and the borrower keeps the remainder. The keeper's balance is unchanged.
      return this.log(
        { ...s0, loans, pool: s0.pool + debt },
        "Liquidate",
        `${(debt / 1e6).toFixed(2)} ADA recovered from collateral · ${((loan.collateral - debt) / 1e6).toFixed(2)} ADA remainder to borrower`,
      );
    });
    return { ok: true };
  };

  proposeParams = (value: DemoParams): { ok: boolean; applyAfter: number } => {
    const applyAfter = now() + 10_000; // demo: 10 s governance delay
    this.set((s) => {
      const s1 = { ...s, pending: { value, proposedAt: now(), applyAfter } };
      return this.log(
        s1,
        "Propose",
        `settings change proposed · applies in ${Math.round((applyAfter - now()) / 1000)}s`,
      );
    });
    return { ok: true, applyAfter };
  };

  applyParams = (): { ok: boolean; error?: string } => {
    const s = this.state;
    if (!s.pending) return { ok: false, error: "No pending proposal." };
    if (now() < s.pending.applyAfter) return { ok: false, error: "The apply delay has not passed yet." };
    this.set((s0) => {
      const p = s0.pending!;
      const s1 = { ...s0, params: p.value, pending: null };
      return this.log(
        s1,
        "Apply",
        `settings applied · ${p.value.paused ? "PAUSED" : "active"} · interest ${(p.value.interestBpsPerStep / 100).toFixed(2)}%/step · LTV ${(p.value.maxLtvBps / 100).toFixed(0)}%`,
      );
    });
    return { ok: true };
  };
}

// ————— derived economics (mirror on-chain) —————

export function dueStep(b: DemoBond, stepMs: number, t: number): number {
  const elapsed = Math.floor((t - b.startedAt) / stepMs);
  return Math.max(0, Math.min(elapsed, b.coupons.length));
}

export function maturityOf(b: DemoBond, stepMs: number): number {
  return b.startedAt + b.coupons.length * stepMs;
}

export function stepsElapsed(openedAt: number, stepMs: number, termSteps: number, t: number): number {
  if (t <= openedAt) return 0;
  return Math.min(Math.floor((t - openedAt) / stepMs), termSteps);
}

export function debtOf(loan: DemoLoan, p: DemoParams, stepMs: number, t: number): number {
  const steps = stepsElapsed(loan.openedAt, stepMs, p.loanTermSteps, t);
  return loan.principal + Math.floor((loan.principal * p.interestBpsPerStep * steps) / 10_000);
}

export function deadlineOf(loan: DemoLoan, p: DemoParams, stepMs: number): number {
  return loan.openedAt + p.loanTermSteps * stepMs;
}

export const demo = new DemoStore();

export function useDemo(): DemoState {
  return useSyncExternalStore(demo.subscribe, demo.getSnapshot, demo.getSnapshot);
}

/** Ticking clock for countdowns/progress (1 s). */
export function useNow(intervalMs = 1000): number {
  return useSyncExternalStore(
    (cb) => {
      const id = setInterval(cb, intervalMs);
      return () => clearInterval(id);
    },
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => Date.now(),
  );
}
