# Bondra

[![ci](https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml/badge.svg)](https://github.com/rahaman786mys/bondra/actions/workflows/ci.yml)
[![demo](https://img.shields.io/badge/demo-GitHub%20Pages-d8b46a)](https://rahaman786mys.github.io/bondra/)

**Hosted demo:** https://rahaman786mys.github.io/bondra/ — the web app with a
simulated ledger (no keys, no funds). **Live mode** (CIP-30 wallet: Eternl, Lace,
Nami) runs locally with `just frontend`: that preview serves `deployment.json` and
proxies Koios same-origin (browsers get no CORS from Koios directly). The CI job
above runs the full devnet suite.

**Fixed-term, transferable bonds on Cardano — prefunded coupons, plus a separate loan desk.**

Bondra is a DeFi protocol built on IOG's [contracts-library](https://github.com/input-output-hk/contracts-library)
(beta) plus a purpose-written Aiken loan desk. A lender deposits ADA and receives a
**transferable CIP-113 bond certificate** carrying a prefunded coupon schedule (the
issuer/sponsor funds the vault reserve). Separately, pool ADA is lent against
overcollateralised escrows; interest grows the pool and can top the reserve up through
governance. Every term — schedule, deadline, LTV, settlement — is enforced by
validators, not by promises.

> Built for the **Cardano DevX Hackathon** (Dec 2026). The on-chain loan desk, the
> off-chain builders and the web UI in this repository are Bondra's own work; the
> bond instrument itself is composed from the contracts-library (vault, issuance,
> PLB custody, Settings governance — reused, not forked).

**Team:** rahaman786mys (@rahaman786mys) — protocol, validators, off-chain builders, UI. Additional members and contacts are listed in the final submission form.

---

## Why this, why now

Cardano's DeFi ecosystem scores **51.3 / 100** against cross-chain benchmarks (Cardano DeFi
assessment, December 2026; 25 categories, tier-weighted). Two findings shape Bondra:

- **No shared vault standard** — there is no ERC-4626 analogue, so yield-bearing claims are
  bespoke per protocol and not portable. Bondra's certificate is a *standardised, transferable
  yield-bearing claim* (CIP-113), redeemable by whoever holds it.
- **On-chain credit and RWA score 42.5, yield vaults 36.3** — and the largest lending market runs
  at **1.0% utilisation**, where borrower demand, not supply, is the binding constraint. Bondra
  therefore starts with a **prefunded, issuer-sponsored bond** (the coupons do not depend on loan
  demand), and treats the loan desk as a separate, experimental credit venue.

## Business model

Bondra is an **issuance rail**, not a promise that lending interest pays coupons:

- **Who pays first:** a Cardano DAO/protocol treasury that already budgets holder incentives
  sponsors a capped bond series and **prefunds its coupon reserve**. Bondra charges an issuance
  and servicing fee (pricing hypothesis: 50–100 bps of the raise, quoted separately from network
  costs).
- **Who buys:** treasuries and ADA holders wanting fixed-term yield **with an exit** — the
  certificate is transferable before maturity, unlike a locked vault receipt.
- **Who borrows:** SPOs/DReps/treasury operations needing short ADA liquidity without selling
  stake. Interest accrues to the pool; governance can use it to top the reserve up.
- **Why the numbers can close:** the reserve is funded upfront, so coupons are covered by
  construction. The loan desk's spread is upside, not the payout source. A break-even view of the
  desk (coupon 6%/term vs borrower 300 bps/step + origination) is in the pitch deck.

## What it does

```
deposit ADA ──► vault (CIP-113) ──► certificate at your stake credential
                                  │
              step k arrives  ────┤ claim ──► cNt coupon (asset name = amount)
                                  │
              maturity        ────┤ graduate ──► principal coupon
                                  │
              burn cNt at vault ──┴────────────► paid exactly what it says
```

and, on the other side of the desk:

```
lock ADA collateral ──► loan escrow + one-shot note NFT ──► borrow from the pool
repay (borrower-signed)  ──► pool gains principal + linear interest ──► collateral back
after deadline           ──► anyone may liquidate: debt settled from collateral, remainder back
```

### Design decisions

| Decision | Why |
|---|---|
| **One script for pool + escrows** (`loan_desk`, dispatched by inline datum) | A validator parameterised by another script's hash can never be deployed (hashes would be mutually self-referential). Each branch reads the desk hash from its **own input's** payment credential instead. |
| **Note = one-shot NFT parameterised by the borrower's seed UTxO** | Opening a loan spends the seed to mint the note; no note can ever be minted twice. Burning exactly −1 is the only way collateral leaves. |
| **Collateral never over-seized** | ADA-only desk: liquidation settles the debt **from the collateral** and returns only the remainder. Opening enforces debt-at-maturity ≤ collateral, so the pool can always recover its debt and the borrower keeps the surplus. |
| **No oracle** | Coupon amounts are baked at deploy time; interest is linear per step from Settings parameters. Nothing to manipulate. |
| **Settings as the only admin surface** | The desk validators trust no key. They read `pause_protocol` / rates from a contracts-library Settings reference input, which takes a two-transaction propose → apply lifecycle with a delay. |
| **Transferable by construction** | The certificate is a CIP-113 asset at the PLB, holder-staked. Selling it moves the remaining coupons and the principal claim with it. |

## Submission checklist

| Requirement | Where |
|---|---|
| New public repo, first commit generated by cardano-init | https://github.com/rahaman786mys/bondra (first commit `498514c`) |
| Built with contracts-library | Bond instrument = library `event_triggered` assets; Settings = library typed validator |
| `just build` and `just test` pass, devnet end-to-end included | Local + the `ci` workflow (Ubuntu, real Yaci DevKit) |
| Tests for our validators | 25 Aiken checks in `on-chain/validators/bondra.ak`; devnet integration in `off-chain/src/bondra.integration.test.ts` |
| Validators deployed to preprod, addresses/policy IDs in README | See “Deployed scripts (preprod)” above |
| README lists the team and gives an overview | Top of this file (overview); team names are in the submission form |
| Frontend against preprod via one documented command, `.env.example`, external provider key | `just frontend` · `ui/.env.example` (Koios keyless, or a Blockfrost key) |
| Pitch showing possible profitability | `docs/pitch.pdf` (six slides · business model on 05) |

## Repository

```
bondra/
├── on-chain/                 Aiken — Bondra's loan desk + note policy (+ 19 unit tests)
│   └── validators/bondra.ak
├── off-chain/                MeshJS/TypeScript — settings lifecycle, loan desk builders,
│   └── src/                  bond (CIP-113) wrappers, CLI, integration tests
├── ui/                       Vite + React web app (5 screens; demo + live mode)
├── devnet/                   Yaci DevKit integration harness
├── blueprint/plutus.json     CIP-57 blueprint (generated by `just build`)
└── spec/bondra.md            protocol specification, invariants, threat model
```

## Quick start

```bash
just build          # Aiken blueprint → off-chain package → UI bundle
just test           # Aiken (19) + off-chain unit tests; devnet leg skips without a devnet
```

A full end-to-end proof needs a devnet (Yaci DevKit). On Linux/macOS:

```bash
just -f devnet/Justfile dev     # starts Yaci, writes .env
just -f off-chain/Justfile test # integration: Settings launch → pool funding →
                                # open loan → repay → pause blocks lending
```

On Windows, run the devnet leg under **WSL** (`devnet/scripts/devnet-test.sh`); Yaci's
npm binary does not ship a win32 build. The script brings the devnet up and down
itself and leaves the log in `logs/`.

The full bond path has its own harness — it deploys the CIP-113 core, applies the
bond, creates the vault, then deposits, claims, redeems, graduates and redeems the
principal through this repo's CLI:

```bash
cd devnet && bash scripts/bondra-cli-demo.sh   # WSL on Windows; log in logs/
```

### Web UI

```bash
just -f ui/Justfile dev     # http://localhost:5173
```

The interface is designed as an **issuing house on ledger paper**, not a dark
dashboard: engraved serif type (Fraunces), drafting grid and paper grain, an
animated guilloché rosette, a pointer-tilt certificate with a 3-D seal,
perforated coupon stubs, press-stamp acknowledgements and a docket-style loan
schematic. Behind everything runs a **living engraving**: three drifting lathe-work
wave layers, a pointer-following ink bloom and a slow light sweep across the paper.
Coupons can be **torn off the certificate and dragged into the vault** to be burned
(the tear is the redemption interaction, not a button), and the loan docket shows a
**coupon-coverage** panel: interest earned per step against the coupons maturing.
Two themes — the paper ledger and the **night desk** — toggle from the
masthead, follow `prefers-color-scheme` on first visit and persist; the layout is
responsive down to 390 px. Add `?still=1` to freeze ambient motion (useful for
screenshots and recording). When an embedded browser throttles animation frames,
`?still=1` also jumps every spring to its end state.

The UI opens in **demo mode**: a fully interactive simulation that follows the
protocol's real economics (15 s demo cadence so the whole lifecycle is watchable).
Mint a bond, claim coupons step by step, redeem them at the vault, transfer the
certificate to the Buyer persona, claim the remaining coupons as the new holder,
graduate at maturity and redeem the principal. Open a loan, repay it, liquidate a
keeper's position. Propose and apply a Settings change.

### Live mode

Serve a `deployment.json` next to the app and connect a CIP-30 wallet (Lace, Eternl,
Nami). The file names only public chain data — never a mnemonic or API secret:

```bash
just -f off-chain/Justfile settings-init   # launch a Settings instance (or use an existing one)
just -f off-chain/Justfile core-init       # CIP-113 core (devnet)
just -f off-chain/Justfile bond-init       # apply the bond, create + fund the vault
cd off-chain && npx tsx src/cli.ts ui-config  # writes ui/public/deployment.json
```

`ui-config` derives the file from `.env`, `settings.json` and `bondra.json`. The
file names the network, a same-origin provider path (`/koios` or `/blockfrost`)
and the Settings identity — never a mnemonic or a provider key. Serve the app
through `just frontend` (or any server that proxies those paths) so the browser
can reach the indexer. With the file present, the UI reads the live Settings
datum and pool and builds real transactions through the same builders the CLI
and the integration tests use. The schema is documented by
[`ui/public/deployment.example.json`](ui/public/deployment.example.json).

## What is proven

| Layer | Evidence |
|---|---|
| On-chain loan desk | `aiken check`: **25 checks, 0 errors** — pin-and-bind loan identity, decoy-output rejection, upper-bound interest, snapshot rate/term, liquidation recovery, pause/exits, plus raw-`Data` cast probes |
| On-chain ↔ off-chain | Yaci DevKit integration: **11/11** — Settings launch, fund pool (fragmented pool), open loan, repay, paused lending rejected |
| Preprod | Hardened desk deployed and exercised on public preprod: open `3ad9c209…`, repay `05c93b5f…` (identities above) |
| Bond (CIP-113) | Full CLI flow on Yaci DevKit: **settings-init → core-init → bond-init → deposit → claim → redeem coupon → graduate → redeem principal → ui-config**, all confirmed on chain (`logs/bondra-cli-demo.log`). The library's e2e suite proves the same parts upstream; this proves Bondra's wiring |
| UI | Vite production build; full demo lifecycle walked in a browser; read-only preprod board; live mode wired to the same builders |

The protocol specification, invariants (L1–L9) and threat model live in
[`spec/bondra.md`](spec/bondra.md). Known limits are listed there too: no partial
repay, ADA-only collateral, no keeper bounty, and a beta/unaudited library.

### Security hardening

The desk was reviewed against a set of concrete attack ideas and each fix has a
regression test in `on-chain/validators/bondra.ak` (see
[`SECURITY.md`](SECURITY.md) for the review table):

- note identity is pinned to `(note_policy, token_name)` in the escrow datum;
- exactly one escrow output/input per transaction, and its datum and value are
  read from the same output at the desk address (kills decoy-output attacks);
- interest is computed from the transaction's **upper** validity bound, with a
  finite bound required, and `opened_at` must lie inside the open tx's range;
- rate and term are snapshotted at open, so Settings updates cannot reprice a
  live loan; Settings LTV must be in `1..10_000` bps;
- pause gates **new risk only** (`Mint`/`Lend`); repay, settlement and
  liquidation always work;
- liquidation recovers the debt **from the collateral** and returns the
  remainder to the borrower (the open-time bound guarantees debt ≤ collateral).

## Settings lifecycle

Bondra's risk parameters are stored, enveloped, in the library's typed Settings:

```
ProtocolSettings { pause_protocol, interest_bps_per_step, max_ltv_bps, loan_term_steps }
as Constr 0 [ Constr 0 [ Bool, Int, Int, Int ] ]   // outer = typed-settings envelope
```

`interest_bps_per_step` is basis points of principal per coupon step (100 = 1%);
`max_ltv_bps` bounds `principal × 10 000 ≤ collateral × max_ltv_bps` at open;
`loan_term_steps` sets the deadline `opened_at + term × interval`.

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

The hackathon requires the validators deployed to Cardano **preprod** with the
script addresses and policy IDs listed, plus a frontend that runs against
preprod with a single command.

```bash
# 1. Preprod Settings instance (needs a funded preprod wallet + provider key in .env).
#    CARDANO_NETWORK=preprod, DEMETER_API_KEY or a Blockfrost project id, MNEMONIC.
just -f off-chain/Justfile settings-init 0     # writes off-chain/settings.json
just -f off-chain/Justfile fund-pool 100       # optional: seed the desk's pool

# 2. One-command preprod frontend (writes ui/public/deployment.json, builds, serves).
cp ui/.env.example ui/.env                     # keyless Koios by default
just frontend                                  # http://localhost:4173 → Live → connect wallet
```

`just frontend` reads the provider configuration from `ui/.env`, the Settings
deployment from `off-chain/settings.json`, and serves the built app with
same-origin proxies: `/koios` (keyless, the verified path) and `/blockfrost`.
A Blockfrost project id in `ui/.env` is added to the `/blockfrost` request by
the **server-side** proxy, so it never appears in `ui/public/deployment.json`
or the JavaScript bundle; the public file names only the network, the proxy
path and the Settings identity. In the app, switch to **Live** and connect a
CIP-30 wallet (Eternl, Lace or Nami) — that wallet signs every transaction.
The hosted Pages copy is a static simulation and intentionally has no
deployment.

### Deployed scripts (preprod)

Deployed and exercised on Cardano **preprod** with a keyless Koios provider
(`settings-init` → `fund-pool` → `open-loan` → `repay`). Addresses are derived
from the Settings instance; the note policy is re-parameterised per loan.

| Script | Address / Policy ID |
|---|---|
| Settings (typed) | policy `251f270b9f3759a8e978ad215523c96488cda03ca93e90f7d3994afb` · `addr_test1wqj37fctnum4n28f0zkjz4fre9jg3ndq8j5nay8h6wv547cyun3p7` |
| Loan desk (spend, hardened) | `addr_test1wzpa4p59qf8dz7jq7r3m0g8mjzv5d40u87hdmwvss2mg8ccjez950` · hash `83da8685024ed17a40f0e3b7a0fb909946d5fc3faeddb99082b683e3` |
| Loan note (mint, one-shot per loan) | example policy `3e7c6becc3c600e983101b99c94ec653464b3f0a7ac359a11502f8d0` (token `loan-pre1`) |

Preprod transactions (proof the hardened desk runs on-chain):

| Step | Tx |
|---|---|
| Launch Settings instance | `3716950663508a6b3b8b726b754ed4a9a3b4bf3d9f8cd48bd4d7b76efb3c20a6` |
| Fund the hardened pool | `bb12aa83aed1465ee8f5065c1813573feddfdc826324b03ac305e03a57635394` |
| Open loan (150 ADA collateral / 50 ADA borrowed) | `3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624` |
| Repay loan | `05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee` |

The frontend is served against this deployment with a single command:

```bash
cp ui/.env.example ui/.env   # KOIOS_URL is keyless; a Blockfrost key also works
just frontend                # http://localhost:4173 → Live → connect CIP-30 wallet
```

## Pre-existing open source

Bondra is built on, and clearly identifies, the following pre-existing work. Only
Bondra's own additions are claimed as new for the hackathon:

| Component | Role | Licence / source |
|---|---|---|
| cardano-init | Repo scaffold; the **first commit** is its generated project | Apache-2.0 · input-output-hk/cardano-init |
| contracts-library (Aiken + MeshJS) | CIP-113 event-triggered bond (vault, issuance, PLB custody, registry), typed Settings, MeshJS builders | Apache-2.0 · input-output-hk/contracts-library (beta) |
| CIP-113 programmable tokens | Core scripts vendored from the library's e2e deployment tooling (`off-chain/src/cip113/`) | Apache-2.0 · cardano-foundation/cip113-programmable-tokens |
| MeshJS | Transaction building (`@meshsdk/core 2.0.1`) | Apache-2.0 |
| Fraunces / IBM Plex | Web typography (Google Fonts) | SIL OFL |

**Provenance:** the repository was created at 13:45 UTC on 10 Dec 2026 (after
the 12:00 UTC kickoff), public from the start; its first commit `498514c` is the
unmodified cardano-init scaffold. All Bondra work is in later commits.

**Bondra's own additions:** `loan_desk` + `loan_note` validators, the escrow
datum and identity rules, the Settings envelope/interest/LTV math, MeshJS loan
builders, CLI, devnet proof scripts, and the web app.

**Tooling disclosure.** Beyond the table above, Bondra ships small pieces of
general-purpose tooling written for this project and disclosed as such:
`off-chain/src/koios.ts` (a `fetch` transport + `/tip` mapping for Mesh's Koios
provider — Mesh's axios client is rejected by the public endpoint),
`ui/scripts/preprod-config.mjs` (writes the browser deployment from `.env`),
`scripts/preprod-deploy.sh`, and the GitHub Actions workflows. These are
plumbing, not protocol logic; all application-specific contracts and business
logic are new work built during the hackathon.

## Security & status

This is a hackathon prototype. The contracts-library is **beta and unaudited**;
the loan desk has 25 unit checks, a devnet integration suite, a preprod run, and
the hardening described in [`SECURITY.md`](SECURITY.md), but **no third-party
audit**. The demo mode is simulated and moves no funds. Script hashes must be
re-derived after any version bump. Do not deploy with real value without an
audit.
