# Bondra — demo script

**The certificate changes hands. Its unclaimed coupons and principal claim follow it.**

Bondra gives a Cardano treasury a way to fund coupons upfront and issue transferable, fixed-term ADA certificates. The certificate walkthrough uses simulated ADA. The separate loan desk has historical open and repay receipts on Cardano Preprod.

## Set up

Open the [hosted Simulation](https://rahaman786mys.github.io/bondra/) in a fresh browser profile, with **Holder** selected. For a local rehearsal, use `just -f ui/Justfile dev` and open <http://localhost:5173>. Add `?still=1` for a still layout. Keep the two fallback images below ready.

The offer is **100 ADA principal · four 2.50 ADA coupons**. The Simulation advances one step every 15 seconds. Neither its transfer nor its coupon redemption submits a transaction.

## 60-second opening

| Time | On screen | Say |
|---|---|---|
| 0–10 s | Point to the offer. Press **Issue a demo bond** and mint one 100 ADA certificate. | “The certificate changes hands. Its unclaimed coupons and the principal claim follow it. Bondra lets a Cardano treasury fund those coupons upfront.” |
| 10–28 s | Choose **View certificate**. When **Claim** appears, claim coupon 1. Press **Redeem 2.50 ADA**. | “This Simulation uses 100 ADA of principal and four 2.50 ADA coupons. The Holder claims and redeems the first coupon before the transfer.” |
| 28–44 s | Press **Transfer to demo buyer**, **Sign the transfer**, then **View as Buyer**. Point to coupon 1 paid, coupons 2–4 locked and the 100 ADA principal claim. | “The Buyer now holds the certificate. The first coupon stays paid to the original Holder. The Buyer can claim the remaining 7.50 ADA as those coupons come due, plus 100 ADA at maturity.” |
| 44–60 s | Open **View preprod receipts**. Show Open and Repay, then close on the pilot. | “On Cardano Preprod, our separate desk borrowed 50 ADA against 150 ADA of collateral. Repayment restored the 50 ADA to the pool at zero interest and returned all 150 ADA. We propose charging the sponsoring treasury for issuance and servicing. Next: one paid, capped treasury pilot.” |

### Fallbacks

- **By 44 s, if the Buyer view has not appeared:** show [`docs/qa/fallback-buyer-holding.png`](docs/qa/fallback-buyer-holding.png). Say, “This is the captured Buyer view from the Simulation: coupon 1 paid, three coupons still to claim, and 100 ADA principal at maturity.”
- **At 44 s, if the receipts cannot be opened promptly:** show [`docs/qa/fallback-preprod-receipts.png`](docs/qa/fallback-preprod-receipts.png). Say, “These are the historical Cardano Preprod desk receipts. The open used two pool inputs, 10 and 50 ADA. Repayment was 50 ADA at zero interest, and all 150 ADA collateral returned.” Finish with the paid pilot.

Use buttons for the timed run. Dragging a coupon to the vault or dragging the certificate is optional. At maturity, the holder can choose **Graduate**, then **Redeem principal**, for the simulated 100 ADA principal payout.

## Extended walkthrough · 90 seconds

1. **Loan docket · Simulation.** Open a loan with 300 ADA collateral and 100 ADA principal: 33.3% LTV against a 50% cap. Repay it. The pool receives principal plus accrued interest and the borrower gets the full collateral back. The bond reserve is separate.
2. **Overdue position · Simulation.** Use **Liquidate** on the seeded overdue position. In the on-chain desk, liquidation is strictly after the deadline and requires the ability to burn the matching note. Debt is paid from the collateral; any surplus goes to the borrower. There is no keeper bounty, and the surplus can be zero.
3. **Governance · Simulation.** Set interest to 150 bps, select **Propose update**, wait for the simulated countdown and choose **Apply now**. Show the updated offer for new loans. The on-chain desk snapshots the rate and term when a loan opens. The committed Preprod Settings instance uses one authorized key, a propose/apply pair and a configured delay of zero.

## Preprod receipts and board

- [Open · 150 ADA locked, 50 ADA borrowed](https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624)
- [Repay · 50 ADA to the pool at zero interest, all 150 ADA collateral returned](https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee)

From the repository root, `just frontend` serves <http://localhost:4173>. Choose **Live**, then **preprod board** to read Settings, pool ADA and open escrows without a wallet. These values can change after the recorded receipts. The host uses keyless Koios by default; `ui/.env.example` documents the optional server-side Blockfrost key.

The receipts establish the desk's open and repay transactions. The certificate walkthrough is simulated. The separate CIP-113 CLI lifecycle on Yaci is owner-reported; the CIP-113 bond core is not deployed on Preprod in this release. Browser signing and clean-profile note recovery have not been independently verified.

## Product and protocol Q&A

**Who pays, and why now?** A treasury that already budgets holder incentives funds the coupon reserve and pays for issuance and servicing. In the pricing model, a 100,000 ADA series with a 6% term coupon needs a 6,000 ADA coupon reserve. A 50–100 bps issuance fee yields 500–1,000 ADA gross; servicing is quoted separately. The model tests the economics of one capped series, with no assumption of a liquid secondary market.

**Where do payments come from?** The sponsoring treasury prefunds coupons and the depositor supplies principal. Desk interest stays in the pool. The prototype implements no desk-to-reserve remittance. The Simulation's 10% term coupon, the modeled 6% series and the observed zero-interest Preprod repayment describe different things.

**What moves when the certificate transfers?** The right to claim the remaining coupons and the principal at maturity moves to the new holder. A redeemed coupon stays paid. The simulated transfer changes the holder without settling a purchase price.

**Who can change the loan rules?** The desk reads the configured ContractsLibrary Settings reference. One authorized key controls propose/apply on the committed Preprod instance. Pause blocks new note minting and lending. Repay, settlement and liquidation remain subject to their own rules and still need readable Settings. Rate and term already recorded on a loan remain in force.

**What did Bondra build?** cardano-init provided the scaffold. ContractsLibrary provides CIP-113 vault and issuance, programmable custody and typed Settings. Bondra adds the Aiken loan desk and one-shot note policy, MeshJS desk builders, CLI, devnet scenarios and app. The required suite covers 25 Aiken checks, nine off-chain unit tests, one Yaci smoke test and two Yaci desk scenarios. ContractsLibrary 0.2.0 is beta and unaudited.

**What comes next?** One paid, capped treasury pilot that measures fee revenue and the cost of issuance and servicing.
