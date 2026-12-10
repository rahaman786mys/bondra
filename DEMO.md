# Bondra — demo script & pitch notes

One line: **Bondra turns a fixed-term ADA deposit into a transferable, coupon-paying
bond certificate — and lends against it from an on-chain desk whose only admin surface
is a delayed Settings vote.**

## Before the demo

```bash
just build                    # blueprint → off-chain package → UI bundle
just -f ui/Justfile dev       # http://localhost:5173
```

Open the app, press **Demo** (default). The demo is a local simulation that follows
the protocol's real economics; nothing moves on chain. Reset anytime by clearing
site data (`localStorage`), or run `demo.reset()` from the console.

The 15-second step cadence exists so a live audience can watch a full bond mature.
Production vaults bake contractual intervals (e.g. 30 days).

## Design notes (what the judges are looking at)

The app is an *issuing house*, not a dashboard: ledger paper with a drafting
grid, Fraunces display type, vermilion stamps, cobalt arithmetic, guilloché
rosettes, perforated coupon stubs and a 3-D seal. Motion answers actions —
the mint stamps the certificate, claimed coupons settle into the stub, the
loan escrow draws itself, the settings countdown ring drains, the engraved backdrop
drifts and the ink bloom follows your cursor. Toggle **night**
in the masthead for the after-hours theme (it also follows the system preference
on first visit). Add `?still=1` to freeze ambient motion for screenshots or
recording.

## The 60-second path (open with this)

1. **Overview** — "This is a bond desk, not a dashboard. TVL is vault + pool. Coupon
   yield is 10% per term, four steps of 2.50 ADA on a 100 ADA unit — and those
   numbers are baked into the asset, not an oracle."
2. **Mint bond** — set 1 unit, press **Mint**. Point at the certificate graphic:
   "CIP-113 asset at your stake credential. The step lives in the asset name."
3. **My bonds** — wait ~15 s, press **Claim**. "Coupon c2.50 minted. It's a bearer
   token whose *name is the amount*."
4. **Redeem coupons** — tear the coupon stub off the certificate and drop it in the
   vault (or press Redeem). Wallet +2.50 ADA. "Burn-to-pay: the vault pays exactly
   what the name says. No keeper, no oracle."
5. **Transfer certificate** — press *Transfer by hand* and drag the slip onto the Buyer's docket (or sign). Switch to **Buyer**.
   "The remaining coupons and the principal claim moved with the certificate — that's
   what makes it a bond you can sell."
6. **Graduate → Redeem principal** — "At maturity the certificate retires into a
   principal coupon; burn it for the 100 ADA."

## The extended path (90 more seconds)

7. **Loan desk** — open a loan: 300 ADA collateral, 100 ADA borrowed, 33.3% LTV under
   the 50% cap. Repay it; the pool gains principal + interest. "This is where coupon
   yield comes from."
8. Liquidate the seeded desk position (deadline passed). "Keeper settles the debt and
   the collateral goes back to the borrower — on an ADA-only desk liquidation never
   seizes the lock-up."
9. **Governance** — set interest to 150 bps, **Propose update**, wait out the delay,
   **Apply now**. Go back to Loan desk: the new rate is visible, and the coupon
   coverage panel moves with it. "Two transactions,
   enforced delay, no admin key inside the loan validators — only the Settings NFT
   identity."

## What to emphasise to judges

- **Reuse, not a fork.** The bond is the contracts-library's event-triggered asset
  (vault, issuance, PLB custody, registry, Settings). Bondra adds a 450-line Aiken
  loan desk and the whole product surface around it.
- **Self-referential hash trap avoided in public.** Pool and escrow live in one
  datum-dispatched script because two scripts cannot each hold the other's hash as a
  parameter. This is a real Cardano design constraint, documented in the spec.
- **Fail-closed economics.** One-shot notes (seed UTxO), exact −1 burn on close,
  exact debt settlement, LTV checked on both the mint and the pool side.
- **Proven, not promised.** 19 Aiken checks, 11/11 Yaci devnet integration
  (open → repay → pause), real builds; the UI's live mode calls the same builders.
- **Honest scope.** Spec lists the limits: ADA-only collateral, no partial repay,
  interest uses the close-time Settings rate, pause blocks settlement until unpaused.
- **Positioned against the market.** Cardano's DeFi assessment scores the ecosystem
  51.3/100, with no shared vault standard and on-chain credit at 42.5. Bondra's
  certificate is a standardized **transferable yield-bearing claim** — and the
  coverage panel shows the real constraint (borrower demand; the largest lending
  market runs at 1.0% utilization) rather than hiding it.

## Screens

| Screen | What it shows |
|---|---|
| Overview | desk metrics, the BOND-4 instrument, coupon schedule, recent activity, desk health |
| Mint bond | order ticket, total return, live certificate preview |
| My bonds | per-bond coupon timeline (claimed / due / locked), redeem, transfer, graduate, principal |
| Loan desk | pool metrics, LTV-checked open form, positions with repay/liquidate, fund pool |
| Governance | current settings, pending proposal with countdown, propose/apply, script identities, invariants |

## Judge Q&A (short answers)

**Why CIP-113?** It gives the certificate real custody semantics: holder-staked,
programmable logic base, transferable, with the step encoded in the asset name. We
inherit IOG's audited-in-progress logic instead of inventing a token standard.

**Where does yield come from?** Borrower interest: linear per coupon step, settled
into the pool on close. Coupon terms are baked per vault at deploy time.

**What stops a borrower walking away?** Overcollateralization at open (LTV bound,
enforced twice), a one-shot note, and a deadline after which anyone can liquidate.
On this desk liquidation returns collateral — the incentive to repay is keeping the
position usable, and the debt is always settled from the pool.

**What's the trust model?** No oracle, no admin key in the desk. The Settings
instance can pause and change rates for *next* spends; every desk transaction takes
it as a reference input, so its use is visible on chain.

**What would you build next?** Multi-asset collateral with an oracle-priced LTV
module, partial repay, a coupon marketplace, and a governance module for the Settings
proposals (today propose/apply is the library's delay lifecycle).

## Live mode & wallet connect

`just frontend` → open http://localhost:4173 → **Live** → **connect wallet**. Any
CIP-30 extension works (Eternl, Lace, Nami). The local preview proxies Koios
same-origin; the hosted GitHub Pages build is the simulated demo only.

## Live deployment (optional for the demo)

`npx tsx src/cli.ts ui-config` writes `ui/public/deployment.json` from `.env`,
`settings.json` and `bondra.json`; restart the UI and pick **Live**, then connect a
CIP-30 wallet. Everything in live mode builds the same transactions the CLI and the
integration suite prove — Settings reads, pool funding, open/repay/liquidate, and
settings propose → apply.
