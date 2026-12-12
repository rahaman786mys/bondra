# Bondra

**The certificate changes hands. Its unclaimed coupons and principal claim follow it.**

Bondra is a prototype for fixed-term ADA certificates on Cardano. A sponsoring treasury funds the coupon reserve upfront. A holder deposits principal and receives a transferable certificate carrying the remaining coupon rights and the principal claim at maturity.

## Start here

<p><a href="https://rahaman786mys.github.io/bondra/story/"><img src="ui/public/story/poster.png" width="324" alt="Watch Follow the certificate, Bondra’s 78-second film"></a></p>

| Open | What you’ll find |
|---|---|
| **[Hosted Simulation](https://rahaman786mys.github.io/bondra/)** | Issue a certificate with simulated ADA, redeem a coupon and transfer the remaining claims. |
| [Follow the certificate](https://rahaman786mys.github.io/bondra/story/) | A 78-second narrated film with synced captions and a transcript. |
| [Pitch deck](docs/pitch.pdf) | Treasury-funded coupons, sponsor pricing and the paid pilot. |
| [Demo walkthrough](DEMO.md) | The 60-second certificate walkthrough and extended loan desk demo. |
| [Live Preprod receipts](PROOF.md#live-preprod-run--12-december-2026) | The desk opened and repaid a 20 ADA loan on 12 Dec 2026: [open](https://preprod.cardanoscan.io/transaction/a2c314f86c3c2b9359b94e7ab375f06a97597220464bdcc66e3bd4a2ab4e8393) and [repay](https://preprod.cardanoscan.io/transaction/16daeffc3e557f5739508a530b57474eeab3e58458e1eb07ee2aa659314c8054). |
| [Historical Preprod receipts](#historical-preprod-receipts) | The earlier loan desk pair: [open](https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624) and [repay](https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee). |
| [Local Preprod setup](#preprod-deployment--frontend) | Read Settings, available pool ADA and open escrows without a wallet. |
| [Source](#repository) | [Aiken validators](on-chain/validators/), [MeshJS builders](off-chain/src/) and [web app](ui/src/). |

## Why this, why now

Cardano treasuries that already budget holder incentives can earmark that budget for a fixed-term series. CIP-113 gives the holder a transferable claim: the holder can pass on the remaining coupon rights and principal claim before maturity. The model does not assume there is a liquid secondary market.

## Business model

- **First paying customer:** a Cardano DAO or protocol treasury funds a capped coupon reserve and pays Bondra for issuance and servicing.
- **Illustrative pricing:** a 100,000 ADA series with a 6% term coupon needs a 6,000 ADA coupon reserve. A proposed 50–100 bps issuance fee would gross 500–1,000 ADA. Servicing is quoted separately; network costs are passed through.
- **Separate loan desk:** borrowers lock ADA to borrow ADA. Interest accrues to the pool. The prototype has no desk-to-reserve remittance or origination fee.
- **Next milestone:** one paid, capped treasury pilot that measures fee revenue and issuance and servicing costs.

The hosted Simulation uses four 2.50 ADA coupons per 100 ADA principal, or 10% over its term. That walkthrough and the zero-interest Preprod repayment are separate from the pricing model in [the pitch deck](docs/pitch.pdf).

## What it does

Bondra composes the CIP-113 bond and typed Settings from IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library) with its own Aiken loan desk and note policy, MeshJS desk builders, CLI and web app. See [Pre-existing open source](#pre-existing-open-source).

```
deposit ADA ──► vault (CIP-113) ──► certificate at your stake credential
                                  │
              step k arrives  ────┤ claim ──► cNt coupon (asset name = amount)
                                  │
              maturity        ────┤ graduate ──► principal coupon
                                  │
              burn cNt at vault ──┴────────────► redeem the coupon's encoded ADA amount
```

Separately, the loan desk holds an ADA pool and ADA collateral escrows:

- **Open:** lock collateral at the desk, mint a one-shot note and borrow from the pool.
- **Repay:** the borrower signs and burns the matching note. Principal plus accrued interest goes to the pool; the full locked collateral returns to the borrower.
- **Liquidate:** strictly after the deadline, a transaction that can burn the matching note settles the debt from collateral. Any surplus returns to the borrower. There is no keeper bounty.

### Design decisions

| Decision | Purpose |
|---|---|
| One script for pool and escrows | `loan_desk` dispatches by inline datum and identifies its own desk from the spent input's payment credential. |
| One-shot note minting policy | The note policy consumes its seed UTxO on mint. The escrow records the policy ID and asset name used to check the burn. |
| ADA-only collateral | Debt and collateral are denominated in ADA. Opening checks that debt at maturity does not exceed collateral. |
| Settings reference input | The desk reads the configured Settings identity on each spend. A separate authorized key controls propose/apply on that Settings instance. |
| Transferable bond certificate | The CIP-113 certificate carries the unclaimed coupon rights and the principal claim. |

## Repository

| Path | Contents |
|---|---|
| [`on-chain/`](on-chain/) | Aiken loan desk, one-shot note policy and validator checks |
| [`off-chain/`](off-chain/) | MeshJS desk builders, Settings lifecycle, CIP-113 wrappers, CLI and tests |
| [`ui/`](ui/) | React app with Simulation and a local Preprod connection |
| [`devnet/`](devnet/) | Yaci DevKit smoke test, desk scenarios and separate bond CLI harness |
| `blueprint/plutus.json` | CIP-57 blueprint generated by `just build` |
| [`spec/bondra.md`](spec/bondra.md) | Protocol design and threat model |
| [`docs/pitch.pdf`](docs/pitch.pdf) | Pitch and technical appendices |

## Quick start

From the repository root, with the toolchain listed below:

```bash
just build
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

The required test command runs Aiken checks, off-chain unit tests, a Yaci smoke test and the desk integration scenarios. On Windows, use WSL for the Yaci leg. A run that skips devnet does not reproduce the required CI run.

The separate CIP-113 CLI harness exercises Settings setup, bond core setup, vault creation, deposit, coupon claim and redemption, graduation and principal redemption. It runs on an ephemeral Yaci devnet and keeps its generated deployment files in a temporary directory.

```bash
cd devnet && bash scripts/bondra-cli-demo.sh
```

### Web UI

```bash
just -f ui/Justfile dev     # http://localhost:5173
```

The issuing-house interface pairs an engraved certificate with a paper ledger and a night theme. Use the on-screen controls to claim, redeem or transfer. The tear-and-drop interaction is an optional way to redeem a coupon. Add `?still=1` to use the still layout.

In Simulation, issue a 100 ADA certificate with four 2.50 ADA coupons on a 15-second cadence. Claim and redeem one coupon, transfer the certificate, then switch to the Buyer to see the remaining claims. The simulated loan docket and Settings controls are separate from the bond reserve. A Settings change in this model does not establish how an existing on-chain loan is priced.

### Local Preprod

Run [`just frontend`](#preprod-deployment--frontend) from the repository root. Select **Preprod**, then **Preprod board** for wallet-free reads. The board reads the Settings datum, available pool ADA and open escrows. In the hosted Simulation, choose **View Preprod receipts** for the live and historical loan desk transactions.

Transaction controls use a connected CIP-30 wallet and the same desk builders as the CLI. Browser wallet coverage is unverified. The current browser exit flow requires locally stored note parameters; changing browser profiles or clearing site data can leave a note unavailable to that flow.

## Evidence

[![CI](https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml/badge.svg)](https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml)

| Surface | Evidence |
|---|---|
| Build and CI | The [CI workflow](https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml) builds the project and requires the devnet leg. |
| Aiken | 25 checks, zero errors or warnings, including note identity, opening checks, rate and term snapshots, liquidation and repayment while paused. |
| Off-chain and devnet | Twelve off-chain unit tests, one Yaci smoke test and two Yaci desk scenarios: open and repay; builder rejects new lending while paused. |
| Public Preprod | The [live](#live-preprod-receipts) and [historical](#historical-preprod-receipts) open/repay pairs show the desk using split pool liquidity and returning the full collateral. |
| Bond CLI | Separate owner-reported Yaci lifecycle run; see the harness above. |
| Web | Hosted certificate walkthrough in Simulation; local wallet-free Preprod board verified through keyless Koios. |

See [the protocol spec](spec/bondra.md) and [security review](SECURITY.md) for the design and limitations. The desk accepts ADA collateral, settles in full, and pays no keeper bounty. ContractsLibrary 0.2.0 is beta and unaudited.

### Desk checks and limits

- The escrow records the note policy ID and asset name. An exit checks the matching burn; repayment also requires the borrower's signature.
- Opening checks for one escrow output at the desk and reads its datum and collateral from that output. The exit branches do not independently enforce one-to-one escrow/pool pairing.
- `opened_at` must be within the open transaction's finite numerical bounds. Settlement interest uses the finite upper validity bound and is capped at the snapshotted term.
- The opening loan-to-value bound uses Settings. Rate and term are snapshotted at open.
- Pause blocks note minting and lending. Repay, `Settle` and liquidation are not gated by pause; they still require a readable Settings reference and must satisfy their settlement rules.
- Liquidation is strictly after the deadline and requires the matching note burn. Debt goes to the pool and any surplus goes to the borrower. Debt at maturity can equal collateral.

## Settings lifecycle

The desk reads `pause_protocol`, `interest_bps_per_step`, `max_ltv_bps` and `loan_term_steps` from the typed ContractsLibrary Settings datum. The value is encoded as `Constr 0 [Constr 0 [Bool, Int, Int, Int]]`.

One authorized key controls the propose/apply lifecycle for the committed Preprod Settings instance. Its configured `applyDelay` is `0`. This is an authorized two-transaction update. The desk checks the Settings reference and uses the configured parameters for new loans; rate and term already stored on an escrow remain in force.

In the web app, select **Propose** and wait for the proposal to appear as pending on Preprod. When it is eligible, select **Apply now**. Each action submits a separate transaction. A submitted hash does not establish inclusion.

## CLI

```
npx tsx src/cli.ts status
npx tsx src/cli.ts settings-init [delayMs]      # launch Settings
npx tsx src/cli.ts pause | unpause
npx tsx src/cli.ts set-rates <bps> <ltv> <term>
npx tsx src/cli.ts core-init                    # CIP-113 core (devnet)
npx tsx src/cli.ts bond-init                    # apply bond, register, create vault
npx tsx src/cli.ts deposit                      # deposit one unit → certificate
npx tsx src/cli.ts claim <step>                 # claim coupon k
npx tsx src/cli.ts redeem-coupon <amount>       # burn cNt → payout
npx tsx src/cli.ts graduate                     # retire cert → principal coupon
npx tsx src/cli.ts fund-pool <ada>
npx tsx src/cli.ts open-loan <name> <collateralAda> <principalAda>
npx tsx src/cli.ts repay <name> | liquidate <name>
npx tsx src/cli.ts ui-config                    # emit browser deployment
```

## Stack

- **Aiken** `v1.1.24` + `contracts-library-aiken v0.2.0`
- **MeshJS** `@meshsdk/core 2.0.1`, `@contracts-library/meshjs 0.2.0`
- **React 18 + Vite 6** for the web app
- **Yaci DevKit 0.12** for the ephemeral integration devnet

## Preprod deployment & frontend

From the repository root, run:

```bash
just frontend
```

Open <http://localhost:4173>, select **Preprod**, then **Preprod board**. The command uses the committed `off-chain/settings.json` to generate the public deployment config, build the app and serve it with same-origin provider proxies. The wallet-free board requires no mnemonic, wallet or redeployment.

The default is keyless Koios. To use a Preprod Blockfrost project ID, copy `ui/.env.example` to `ui/.env`, set `BLOCKFROST_PROJECT_ID` there, and run the same command. The server proxy supplies the `project_id` header; the generated deployment file and browser bundle carry no key. Only `BLOCKFROST_PROJECT_ID` in `ui/.env` (or `ui/.env.local`) selects the keyed proxy; a root-only key or `DEMETER_API_KEY` is not used by the frontend. Keyless chain reads were verified; the keyed proxy path was exercised with a mock, and a real keyed end-to-end run remains unverified.

### Deployed scripts (Preprod)

This deployment covers the typed Settings instance and the ADA loan desk. The one-shot note policy is parameterized per loan. The CIP-113 bond core is not deployed on Preprod in this release.

| Script | Address / policy ID |
|---|---|
| Typed Settings | `addr_test1wqj37fctnum4n28f0zkjz4fre9jg3ndq8j5nay8h6wv547cyun3p7` · policy `251f270b9f3759a8e978ad215523c96488cda03ca93e90f7d3994afb` |
| Loan desk | `addr_test1wzpa4p59qf8dz7jq7r3m0g8mjzv5d40u87hdmwvss2mg8ccjez950` · hash `83da8685024ed17a40f0e3b7a0fb909946d5fc3faeddb99082b683e3` |
| One-shot loan note | Example policy `3e7c6becc3c600e983101b99c94ec653464b3f0a7ac359a11502f8d0` · asset name `loan-pre1` |

### Live Preprod receipts

| Step | Preprod receipt |
|---|---|
| Open: 50 ADA collateral, 20 ADA borrowed | [`a2c314f8…`](https://preprod.cardanoscan.io/transaction/a2c314f86c3c2b9359b94e7ab375f06a97597220464bdcc66e3bd4a2ab4e8393) |
| Repay: 20.80 ADA (1%/step × 4), 50 ADA collateral returned | [`16daeffc…`](https://preprod.cardanoscan.io/transaction/16daeffc3e557f5739508a530b57474eeab3e58458e1eb07ee2aa659314c8054) |

The live note policy `be703b6b…` was derived from the open-time seed UTxO. The desk pool grew from 60 to 60.80 ADA. [PROOF.md](PROOF.md) records the full evidence and reproduction steps.

### Historical Preprod receipts

| Step | Preprod receipt |
|---|---|
| Launch Settings | [`37169506…`](https://preprod.cardanoscan.io/transaction/3716950663508a6b3b8b726b754ed4a9a3b4bf3d9f8cd48bd4d7b76efb3c20a6) |
| Fund the desk pool | [`bb12aa83…`](https://preprod.cardanoscan.io/transaction/bb12aa83aed1465ee8f5065c1813573feddfdc826324b03ac305e03a57635394) |
| Open: 150 ADA collateral, 50 ADA borrowed | [`3ad9c209…`](https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624) |
| Repay: 50 ADA principal, zero interest, 150 ADA collateral returned | [`05c93b5f…`](https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee) |

The open used two pool inputs of 10 and 50 ADA. Open and repay referenced the same Settings UTxO; the loan note was minted on open and burned on repayment.

## Pre-existing open source

| Component | Role | Source / licence |
|---|---|---|
| cardano-init | Generated initial project scaffold | [input-output-hk/cardano-init](https://github.com/input-output-hk/cardano-init) · Apache-2.0 |
| ContractsLibrary 0.2.0 | Reused event-triggered bond vault and issuance, programmable custody, registry integration, typed Settings and MeshJS builders | [input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library) · Apache-2.0 |
| CIP-113 programmable tokens | Core scripts vendored from the library's end-to-end tooling in `off-chain/src/cip113/` | [cardano-foundation/cip113-programmable-tokens](https://github.com/cardano-foundation/cip113-programmable-tokens) · Apache-2.0 |
| MeshJS | Transaction building | [MeshJS](https://meshjs.dev/) · Apache-2.0 |
| Fraunces and IBM Plex | Web typography | SIL Open Font License |

GitHub records repository creation at `2026-12-10T13:45:37Z`. The first commit, `498514c406f1c01b0a52dff50354cad9c0061abf`, contains the cardano-init scaffold and has author and committer timestamps of `2026-12-10T00:06:23Z`.

Bondra adds `loan_desk`, `loan_note`, the desk's Settings encoding and debt calculations, loan builders, CLI, devnet scenarios and web app. Project tooling includes the Koios fetch adapter in `off-chain/src/koios.ts`, `ui/scripts/preprod-config.mjs`, `scripts/preprod-deploy.sh` and the GitHub Actions workflows.

## Team

- [rahaman786mys](https://github.com/rahaman786mys) — protocol, validators, off-chain builders and UI.

## Security & status

Bondra is a hackathon prototype. ContractsLibrary 0.2.0 is beta and unaudited. The loan desk has validator checks, devnet scenarios and a Preprod open/repay run. It has no third-party audit. See [SECURITY.md](SECURITY.md) for the security review.
