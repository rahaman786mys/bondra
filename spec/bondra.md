# Bondra protocol

> Fixed-term, transferable ADA bonds with a borrowable loan desk, composed
> from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library)
> (beta). The bond instrument itself is the library's **event-triggered
> assets** (tokenized bond, CIP-113) — see the library spec
> (`docs/event-triggered-assets/spec.md`). This document specifies only what
> Bondra adds on top: the **loan desk** (on-chain Aiken in `on-chain/`) and
> the **deployment wiring** (off-chain MeshJS in `off-chain/`).

## Overview

A lender deposits a fixed unit of ADA (the *principal*, baked per bond) into
a bond *vault*. The deposit mints a **transferable certificate** whose asset
name encodes the current coupon step; the certificate lives at the CIP-113
Programmable Logic Base (PLB), holder-staked, so whoever holds it owns the
right to that unit's remaining coupons and principal. Coupons are bearer
`cNt` tokens whose asset name is the lovelace amount they are worth; burning
a coupon at the vault releases exactly that amount (burn-to-pay). At
maturity the certificate retires into a principal coupon.

Separately, vault ADA can be **borrowed** against overcollateralized loan
escrows, turning the vault from a static escrow into a lending pool:

1. A borrower locks ADA collateral in a **loan escrow** at the loan-desk
   script and burns a one-shot **loan note** NFT in the same transaction.
   The note's asset name is the escrow's token name; spending the escrow
   requires burning the note, so the position can only be spent by its
   holder.
2. Anyone (typically the borrower) may **repay** by spending the loan pool
   in a transaction that burns the note, pays the pool `principal +
   interest`, and releases the collateral to the borrower. Interest
   accrues into the pool, funding future coupons.
3. After the loan deadline, anyone may **liquidate**: spend the escrow and
   the pool together, burn the note, return the collateral to the borrower
   (the desk is ADA-only, so collateral is never seized), and settle the
   debt from the pool's balance in the same transaction.

All loan-desk value movement is gated by the contracts-library **Settings**
instance (`pause_protocol`) and by deterministic rate parameters read from
the same Settings datum on every spend: no oracle, no admin key in any
validator parameter beyond the Settings NFT identity.

## Actors

| Actor | Role |
|---|---|
| Issuer | Deploys the CIP-113 core and the bond (registry insert), mints vault NFTs, optionally triggers committed claims/graduations. |
| Lender / holder | Deposits principal, receives the certificate, claims coupons, transfers the certificate, redeems coupons, graduates at maturity. |
| Borrower | Locks collateral + note, borrows ADA from the pool, repays (or is liquidated after the deadline). |
| Keeper | Anyone; calls liquidation after the deadline. |
| Admin | Owns the Settings instance: launches it, proposes/applies `pause_protocol`. |

## Assets

- **Certificate** (`cipPolicy`, one-byte step name): the governed CIP-113
  bond token. Minted only by the library issuance logic on a unit deposit;
  advances by burning the current name and minting the next on each claim.
- **Coupon `cNt`** (`cntPolicy`, decimal lovelace name): bearer claim worth
  exactly the amount in its name. Minted by the library coupon policy on
  claim/graduation; burned at the vault to release ADA.
- **Vault NFT** (`vaultNftCs`): one per vault, minted by the vault authority;
  authenticates the vault UTxO (library I10).
- **Loan note** (`loan_note_policy`, parameterised by settings): a one-shot
  NFT minted when a loan is opened, burned exactly once when the escrow is
  spent (repay or liquidation). Its asset name equals the escrow's token
  name, binding note and escrow 1:1.
- **Loan escrow ADA**: the borrower's collateral, locked at the loan-desk
  script address with an inline `LoanDatum`.

## Validators (Bondra's own, `on-chain/validators/bondra.ak`)

Parameters for every validator below: `settings_policy: PolicyId` and
`settings_token_name: AssetName` — the Settings NFT identity. The Settings
datum's `current` value is

```
ProtocolSettings {
  pause_protocol: Bool,
  interest_bps_per_step: Int,   // interest per coupon interval, basis points (100 = 1%)
  max_ltv_bps: Int,             // max loan-to-value, basis points of collateral
  loan_term_steps: Int,         // loan term in coupon intervals
}
```

encoded enveloped as `Constr 0 [Constr 0 [Bool, Int, Int, Int]]` — the outer
single-field constructor is exactly the `Constr(0, [_])` shape the library's
`settings_typed` validator admits; the inner record is Bondra's settings.
Risk parameters are read from the
Settings reference input on **every** spend, so a Settings update changes
terms for new loans immediately and is visible to all participants.

### `loan_note` (minting policy)

Parameters: `token_name: ByteArray`, `utxo_ref: OutputReference`
(the borrower's seed UTxO, spent when minting), `desk_hash: ByteArray`
(the `loan_desk` script hash), `settings_policy`, `settings_token_name`.

Redeemer: `NoteAction = Mint | Burn` (constructor 0 / 1).

| Redeemer | Must hold |
|---|---|
| `Mint` | `utxo_ref` is spent; exactly `+1` of `token_name` minted; protocol not paused; a `LoanEscrowDatum` output for this token name with `principal * 10_000 <= collateral * max_ltv_bps` (from Settings) exists at the desk address in this tx — the pool's `Lend` branch re-checks the same output, so the loan is sound from both sides. |
| `Burn` | Exactly `-1` of `token_name` burned. |

The pause gate on `Mint` stops new loans while paused; `Burn` is ungated so
existing positions can always close.

### `loan_desk` (spending validator — pool and escrows)

One script serves the lending pool and every loan escrow, dispatched by
the inline datum (`PoolDatum` = pool funds, `LoanEscrowDatum {...}` =
one borrower's collateral lock-up). Sharing a single address lets each
branch identify the other side from its own input's address, so no
validator parameter is self-referential.

Parameters: `interval: Int` (the bond coupon interval, POSIX ms, used for
interest steps and the deadline), `settings_policy`, `settings_token_name`.

Datum (inline): `DeskDatum` — `PoolDatum`, or `LoanEscrowDatum {
borrower: ByteArray, token_name: ByteArray, principal: Int, collateral:
Int, opened_at: Int }` where `opened_at` is the POSIX ms at open; the
deadline is `opened_at + loan_term_steps * interval` from Settings.

Redeemer: `Repay | Liquidate | Settle { note_policy, note_name } | Lend
{ note_policy, note_name }`.

Pool branch (`PoolDatum`):

| Redeemer | Must hold |
|---|---|
| `Lend` | Protocol not paused; note minted `+1` under `note_policy`; a sound escrow output (LTV bound vs Settings, escrow value == datum collateral) is created at the desk address in this tx; the pool's net lovelace (pool-datum UTxOs in − out) drops by exactly `principal`. |
| `Settle` | Protocol not paused; note burned `-1` under `note_policy`; the paired escrow input exists; the pool's net lovelace increases by exactly `principal + interest` (`interest = principal * interest_bps_per_step * steps_elapsed / 10_000`, steps from the validity lower bound capped at `loan_term_steps`). |

Escrow branch (`LoanEscrowDatum`): the `Settle` invariants above (pool
delta == debt, note burned) plus collateral return:

| Redeemer | Must hold |
|---|---|
| `Repay` | Protocol not paused; borrower (`extra_signatories`) signed; pool settles in the same tx; an output pays ≥ `collateral` lovelace to the borrower's payment credential. |
| `Liquidate` | Validity range entirely after the deadline; pool settles in the same tx; collateral returns as above. No signature required. (The pool branch still gates on pause, so liquidation under pause fails — see invariant 3.) |

The escrow input's own value must equal its datum `collateral`, and the
escrow can never be spent twice or by a third party for profit (ADA-only
desk: liquidation forfeits no collateral, it only settles the pool).

### Settings (contracts-library)

The Settings validator ships precompiled in `@contracts-library/meshjs`; it
is not in `blueprint/plutus.json`. Bondra deploys the typed variant and
drives it from `off-chain/src/settings.ts` (`launchSettings`,
`ProtocolSettings.proposePaused/apply`, plus `proposeParams/applyParams`
for rate changes). A change takes two transactions (propose, then apply
after `applyDelay`) — the standard library lifecycle.

## Transactions

### Bond (library builders, `off-chain/src/bond.ts`)

| Flow | Builder | Effect |
|---|---|---|
| Create vault | `createVaultParts` | Mints vault NFT, funds vault with coupon reserve + min-ADA. |
| Register bond | `registerParts` | Registry insert of the bond's node (once). |
| Deposit | `bondDepositParts` | Principal → vault; certificate step 0 → depositor's PLB address. |
| Claim coupon | `claimOwnerParts` | Advance step, mint `cNt(amount_k)` to holder. |
| Transfer | `transferParts` | Certificate moves to a new holder stake. |
| Redeem coupon | `redeemParts` | Burn `cNt`, vault pays its named amount. |
| Graduate | `graduateOwnerParts` | At maturity: retire certificate, mint principal `cNt`. |

### Loan desk (Bondra builders, `off-chain/src/loan.ts`)

| Flow | Effect |
|---|---|
| Open loan | Spend borrower UTxO (seed), mint note `+1` under `loan_note(token_name, seed, desk_hash)`, lock collateral at `loan_desk` with `LoanEscrowDatum`; pool (`PoolDatum` at the same address) pays out `principal` to the borrower in the same tx — pool delta == −principal (`Lend` branch). |
| Repay | Spend escrow + pool at `loan_desk`, burn note, pool gains `principal + interest` (`Settle` branch), collateral → borrower. |
| Liquidate | After deadline: same settlement via the `Liquidate` escrow branch. |

## Invariants

1. **One note per loan.** Minting requires spending the parameterised seed,
   so a note can never be minted twice for the same loan (L1).
2. **Burn exactly once.** Escrow value leaves only in a transaction that
   burns the loan note −1 (L2).
3. **Pause stops new risk, never traps funds.** While paused: no new loans,
   no repayments/liquidations from the pool. Closing paths that return
   collateral are unreachable while paused — the pause is a circuit breaker,
   and unpausing restores them (documented in the threat model).
4. **Debt is paid to the pool, in full.** The pool's net gain on a close
   equals `principal + interest` computed from the escrow datum and the
   Settings rate parameters — no partial settlement, no overpay credit (L3).
5. **Collateral only returns to its owner.** Escrow spends release ADA only
   to the datum's borrower address, on `Repay` (borrower-signed) or
   `Liquidate` (after deadline) (L4).
6. **LTV bound at open.** `principal * 10_000 <= collateral * max_ltv_bps`
   is checked by the off-chain builder and by the mint (the escrow
   continuation in the open tx carries the datum the mint validates
   against) (L5).
7. **Bond invariants (library).** Certificate ownership, one claim per step,
   burn-to-pay exactness, graduation integrity, deposit integrity, name
   monotonicity, vault identity — library spec §6 (I1–I10), inherited
   unchanged.

## Threat model & assumptions

- **Vault solvency.** Coupons are payable only while the vault holds ADA.
  Deposits and top-ups fund it; loans draw from the separate loan pool, so
  bond redemptions are never blocked by lending. If the pool is
  underfunded at open, the open tx simply fails (value preservation).
- **Settings trust.** Whoever controls the Settings instance can pause the
  desk or change rates/LTV for the *next* spend. Existing escrows keep
  their datum terms; interest uses the *current* Settings rate at close,
  so a rate hike benefits the pool at borrowers' expense — disclosed here
  and visible on-chain in every transaction (Settings UTxO is a reference
  input to every loan-desk spend).
- **No oracle.** The desk is ADA-only with deterministic Settings
  parameters; there is no price feed to manipulate and no bad-debt auction.
  Liquidation does not seize collateral — it settles the pool and returns
  the collateral, so the worst case for a borrower is paying the pool, not
  losing the lock-up.
- **Pause semantics.** While paused, escrow collateral is locked (no close
  path). This is intentional for
  a circuit breaker; the demo unpauses to close.
- **Library beta.** `@contracts-library/meshjs` 0.2.0 and
  `contracts-library-aiken` v0.2.0 are pre-release and not audited; CIP-113
  core scripts are vendored from `cardano-foundation/cip113-programmable-tokens`
  by the library's e2e deployment tooling (see `off-chain/src/cip113/`).
  Script hashes are printed by `just settings-init` / the CLI status and
  must be re-verified after any version bump.

## Out of scope

- Multi-asset collateral and oracle-priced LTV (ADA-only by design).
- Partial repayments, refinancing, secondary loan-note trading.
- Governance beyond Settings (DAO proposals over parameters are a roadmap
  item; today the Settings admin proposes/applies with a delay).
