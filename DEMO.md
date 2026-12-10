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

1. **Overview** — point at the offer strip: **“100 ADA principal · four 2.50 ADA coupons”**
   next to **Issue a demo bond**. "This is a bond desk, not a dashboard. The treasury
   has already funded those coupons; the certificate carries them."
2. **Mint bond** — press **Issue a demo bond**, keep 1 unit, press **Mint 1 certificate ·
   100 ADA**. On success press **View certificate** (not Close). "CIP-113 asset at your
   stake credential. The step lives in the asset name."
3. **My certificates** — the new certificate is first, with **next in 15 s**. When
   **Claim** appears, press it and close the modal. "Coupon c2.50 minted. It's a bearer
   token whose *name is the amount*."
4. **Redeem 2.50 ADA** — press the green **Redeem 2.50 ADA** on the held coupon row (or the
   global button), then close. Wallet +2.50 ADA. "Burn-to-pay: the vault pays exactly what
   the name says. No keeper, no oracle." The tear-and-drag tray stays as an optional flourish.
5. **Transfer to demo buyer** — press **Transfer to demo buyer**, then **Sign the transfer**
   in the docket. On success press **View as Buyer** (or use the banner). "The remaining
   coupons and the principal claim moved with the certificate — that's what makes it a
   bond you can sell." The Buyer view shows coupons 2–4 locked and the principal claim.
6. **Graduate → Redeem principal** (optional, at maturity) — "At maturity the certificate
   retires into a principal coupon; burn it for the 100 ADA."

## The 60-second opening (spoken, with the demo)

- **0–12 s · Mint:** “What if the right to the next ADA payment could change hands?
  Bondra lets Cardano treasuries issue transferable certificates with coupons funded upfront.”
- **12–28 s · Show the certificate:** “In this simulation, I lock 100 ADA and get a
  certificate with four 2.50 ADA coupons. The treasury has already funded those payments.”
- **28–44 s · Redeem, transfer, switch to Buyer:** “I redeem the first coupon. Now I hand
  the certificate to the buyer. The remaining coupons and the right to principal at
  maturity go with it.”
- **44–60 s · Show proof and close:** “Separately, our loan desk opened and repaid a 50 ADA
  loan on Cardano preprod. We propose charging the sponsor an issuance fee plus servicing.
  Our next milestone is one paid, capped treasury pilot.”

Fallback screenshots if the live demo stalls:
`docs/qa/fallback-buyer-holding.png` (Buyer holding the certificate) and
`docs/qa/fallback-preprod-receipts.png` (the preprod repayment receipt).

## The extended path (90 more seconds)

7. **Loan desk** — open a loan: 300 ADA collateral, 100 ADA borrowed, 33.3% LTV under
   the 50% cap. Repay it; the pool gains principal + interest. "This grows the pool —
   the coupons themselves are prefunded in the vault, so they never depend on borrower
   demand."
8. Liquidate the seeded desk position (deadline passed). "Keeper recovers the debt from
   the collateral and the borrower gets only the remainder — the desk never seizes the
   whole lock-up."
9. **Governance** — set interest to 150 bps, **Propose update**, wait out the delay,
   **Apply now**. Go back to Loan desk: the new rate is visible, and the coupon
   coverage panel moves with it. "Two transactions,
   enforced delay, no admin key inside the loan validators — only the Settings NFT
   identity."

## What to emphasise to judges

- **Reuse, not a fork.** The bond is the contracts-library's event-triggered asset
  (vault, issuance, PLB custody, registry, Settings). Bondra adds a new Aiken
  loan desk and the whole product surface around it.
- **Self-referential hash trap avoided in public.** Pool and escrow live in one
  datum-dispatched script because two scripts cannot each hold the other's hash as a
  parameter. This is a real Cardano design constraint, documented in the spec.
- **Fail-closed economics.** One-shot notes (seed UTxO), exact −1 burn on close,
  exact debt settlement, LTV checked on both the mint and the pool side.
- **Proven, not promised.** 25 Aiken checks (including exploit regressions) and an
  11-test devnet CI run — 9 off-chain unit tests plus 2 Yaci end-to-end tests
  (open → repay, paused lending rejected); the UI's live mode calls the same builders.
- **Hardened after review.** Note identity pinned in the escrow datum; one escrow per tx
  with datum+value from the same output; interest from the upper validity bound; rate/term
  snapshotted at open; pause gates new risk only; liquidation recovers debt from collateral.
  See `SECURITY.md`.
- **Honest scope.** ADA-only collateral, no partial repay, no keeper bounty, beta/unaudited
  library.
- **Positioned against the market.** Cardano's DeFi assessment scores the ecosystem
  51.3/100, with no shared vault standard and on-chain credit at 42.5. Bondra's
  certificate is a standardized **transferable yield-bearing claim** — and the
  coverage panel shows the real constraint (borrower demand; the largest lending
  market runs at 1.0% utilization) rather than hiding it.

## Judge map (criterion → artifact)

| Criterion | Where to look |
|---|---|
| Technical execution | `on-chain/validators/bondra.ak` (25 checks), `off-chain/src/loan.ts`, CI workflow with real Yaci devnet |
| Innovation & real-world applicability | CIP-113 transferable claim + prefunded coupon rail; `README.md` "Why this, why now" and the 51.3/100 assessment |
| Completion | Preprod identities + tx hashes in the README; `just frontend` one-command live mode; hosted demo |
| Security | `SECURITY.md` review table; regression tests for each fixed exploit; paused exits test |
| Tools | cardano-init first commit; contracts-library Settings + CIP-113 vault; blueprint + builders |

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

**Where does yield come from?** The coupon reserve is prefunded by the issuer/sponsor,
so coupons are covered by construction. Borrower interest grows the loan pool and can
top the reserve up through governance; it is upside, not the payout source.

**What stops a borrower walking away?** Overcollateralisation at open (LTV bound,
enforced by both the note and the pool), a one-shot note pinned to the escrow datum, and
a deadline after which anyone can liquidate. Liquidation recovers the debt from the
collateral; the borrower keeps only the remainder.

**What's the trust model?** No oracle, no admin key in the desk. The Settings
instance can pause and change rates for *next* spends; every desk transaction takes
it as a reference input, so its use is visible on chain.

**What would you build next?** Multi-asset collateral with an oracle-priced LTV
module, partial repay, a coupon marketplace, and a governance module for the Settings
proposals (today propose/apply is the library's delay lifecycle).

## Live mode & wallet connect

`just frontend` → open http://localhost:4173 → **Live**. Without a wallet, use
**preprod board** to read the live Settings, pool and loans; to transact, **connect wallet**. Any
CIP-30 extension works (Eternl, Lace, Nami). The local preview proxies Koios
(and Blockfrost, when a key is set) same-origin; the hosted GitHub Pages build
is the simulated demo only.

The masthead labels the hosted build **Simulation**; **View preprod receipts**
opens the two real loan-desk transactions on any build, with the certificate
walkthrough explicitly marked as simulated. The local preprod board is labelled
**Preprod · read-only** and shows chain balances only, never mixing them with the
simulated totals.

## Live deployment (optional for the demo)

`npx tsx src/cli.ts ui-config` writes `ui/public/deployment.json` from `.env`,
`settings.json` and `bondra.json`. The file carries a same-origin provider path
(`/koios` or `/blockfrost`), never a key: serve through `just frontend` so the
proxy exists, restart the UI and pick **Live**, then connect a CIP-30 wallet.
Everything in live mode builds the same transactions the CLI and the integration
suite prove — Settings reads, pool funding, open/repay/liquidate, and settings
propose → apply.
