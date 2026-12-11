# Bondra — demo script

**The certificate changes hands. Its unclaimed coupons and principal claim follow it.**

A sponsoring Cardano treasury funds the coupons upfront. The certificate walkthrough uses simulated ADA. The separate loan desk has historical open and repay receipts on Cardano Preprod.

## Set up

Open the [hosted Simulation](https://rahaman786mys.github.io/bondra/) in a fresh browser profile, with **Simulation** and **Holder** selected. To rehearse locally, run `just -f ui/Justfile dev` and open <http://localhost:5173>. Add `?still=1` for the still layout. Open both fallback images in adjacent tabs and make sure they are fully loaded before starting the clock.

The offer is **100 ADA principal · four 2.50 ADA coupons**. The Simulation advances one step every 15 seconds. Issuance, transfer and coupon redemption in the Simulation move no funds and submit no transactions.

## 60-second opening

| Time | On screen | Say |
|---|---|---|
| 0–12 s | Point to the offer and press **Issue a demo bond**. At about **9 s**, mint one certificate, then choose **View certificate**. | “The certificate changes hands. Its unclaimed coupons and principal claim follow it. A Cardano treasury funds the coupons upfront.” |
| 12–28 s | When **Claim** appears for coupon 1 (around 24–26 s), claim it. Close the result, choose **Redeem 2.50 ADA**, then close the redemption result. | “In Simulation, this is 100 ADA of principal and four 2.50 ADA coupons. The Holder redeems coupon one.” |
| 28–36 s | Choose **Transfer to demo buyer** and **Sign the transfer**. In the result dialog, choose **View as Buyer**. | “The Holder signs the transfer. The redeemed coupon stays paid.” |
| 36–44 s | Bring the coupon ledger into view. Point to coupon 1 paid, coupons 2–4 locked and the Buyer’s 100 ADA principal claim. After the Buyer line, open **View Preprod receipts** at about **41 s**. | “Three coupons left, plus 100 ADA at maturity.” |
| 44–60 s | Show both historical receipts together, then close on the pilot. | “Preprod desk: 50 ADA borrowed and repaid at zero interest. All 150 ADA collateral returned.” Then: “Next: one paid, capped treasury pilot for issuance and servicing.” |

### Fallbacks

- **At 36 s, if the Buyer view is not ready or coupon 2 has unlocked:** show [`fallback-buyer-holding.png`](docs/qa/fallback-buyer-holding.png). Say, “Captured Buyer view: three coupons left and the principal claim.” If there’s time, return to the app, dismiss any open transaction result and select **View Preprod receipts**.
- **At 42.5 s, if the receipts dialog is not ready:** switch directly to [`fallback-preprod-receipts.png`](docs/qa/fallback-preprod-receipts.png). Say, “Captured Preprod receipts: 50 ADA repaid at zero interest. All 150 ADA collateral returned.” Then use the same paid-pilot close.

Use buttons for the timed run. Dragging a coupon or the certificate is optional. At maturity, the holder can choose **Graduate**, then **Redeem 100.00 ADA**, for the simulated principal payout.

## Extended walkthrough · 90 seconds

1. **Loan docket · Simulation.** Open a loan with 300 ADA collateral and 100 ADA principal: 33.3% LTV against a 50% cap. Repay it. The pool receives principal plus accrued interest and the borrower gets the full collateral back. The bond reserve is separate.
2. **Overdue position · Simulation.** Use **Liquidate** on the seeded overdue position. The on-chain desk allows liquidation strictly after the deadline and requires the matching note burn. Debt is paid from collateral; any surplus returns to the borrower. There is no keeper bounty. The surplus can be zero.
3. **Governance · Simulation.** Set interest to 150 bps, select **Propose**, wait for the simulated countdown and select **Apply now**. Show the updated offer for new loans. The on-chain desk snapshots the rate and term when a loan opens. The committed Preprod Settings uses one authorized key and a configured delay of zero; **Propose** and **Apply now** are separate Preprod transactions.

## Preprod receipts and board

- [Open · 150 ADA locked, 50 ADA borrowed](https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624)
- [Repay · 50 ADA to the pool at zero interest, all 150 ADA collateral returned](https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee)

From the repository root, `just frontend` serves <http://localhost:4173>. Select **Preprod**, then **Preprod board**, to read Settings, pool ADA and open escrows without a wallet. These values can change after the recorded receipts. The default is keyless Koios; `ui/.env.example` documents the optional server-side Blockfrost key.

The historical receipts cover the desk’s open and repay transactions. The certificate walkthrough is a Simulation. The separate CIP-113 CLI lifecycle on Yaci is owner-reported; the bond core is not deployed on Preprod in this release. Browser signing and clean-profile note recovery have not been independently verified.

## Product and protocol Q&A

**Who pays, and why now?** A treasury that already budgets holder incentives funds the coupon reserve and pays for issuance and servicing. In the pricing model, a 100,000 ADA series with a 6% term coupon needs a 6,000 ADA coupon reserve. A 50–100 bps issuance fee yields 500–1,000 ADA gross; servicing is quoted separately. The model tests the economics of one capped series, with no assumption of a liquid secondary market.

**Where do payments come from?** The sponsoring treasury prefunds coupons and the depositor supplies principal. Desk interest stays in the pool. The prototype implements no desk-to-reserve remittance. The Simulation's 10% term coupon, the modeled 6% series and the observed zero-interest Preprod repayment describe different things.

**What moves when the certificate transfers?** The right to claim the remaining coupons and the principal at maturity moves to the new holder. A redeemed coupon stays paid. The simulated transfer changes the holder without settling a purchase price.

**Who can change the loan rules?** The desk reads the configured ContractsLibrary Settings reference. One authorized key controls propose/apply on the committed Preprod instance. Pause blocks new note minting and lending. Repay, settlement and liquidation remain subject to their own rules and still need readable Settings. Rate and term already recorded on a loan remain in force.

**What did Bondra build?** cardano-init provided the scaffold. ContractsLibrary provides CIP-113 vault and issuance, programmable custody and typed Settings. Bondra adds the Aiken loan desk and one-shot note policy, MeshJS desk builders, CLI, devnet scenarios and app. The required suite covers 25 Aiken checks, nine off-chain unit tests, one Yaci smoke test and two Yaci desk scenarios. ContractsLibrary 0.2.0 is beta and unaudited.

**What comes next?** One paid, capped treasury pilot that measures fee revenue and the cost of issuance and servicing.
