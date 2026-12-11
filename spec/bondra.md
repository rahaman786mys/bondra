# Bondra protocol

> Fixed-term, transferable ADA bonds with a borrowable loan desk, composed
> from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library)
> (beta). The bond instrument is the library's **event-triggered assets**
> (tokenized bond, CIP-113) — see the library spec
> (`docs/event-triggered-assets/spec.md`). This document specifies what Bondra
> adds on top: the **loan desk** (on-chain Aiken in `on-chain/`) and the
> **deployment wiring** (off-chain MeshJS in `off-chain/`).

## Overview

A holder deposits a fixed unit of ADA (the *principal*, baked per bond) into a
bond *vault*. The deposit mints a **transferable certificate** whose asset name
encodes the current coupon step; the certificate lives at the CIP-113
Programmable Logic Base (PLB), holder-staked, so whoever holds it owns the right
to that unit's remaining coupons and principal.

**Coupons are prefunded.** Deposits and permissionless vault top-ups fund the
vault's reserve; coupons are bearer `cNt` tokens whose asset name is the
lovelace they are worth. Burning one at the vault releases exactly that amount
(burn-to-pay). At maturity the certificate retires into a principal coupon.
Loan interest does **not** automatically pay coupons: the loan desk is a
separate pool, and moving its interest into a vault reserve is a governance
action, not an enforced route.

Separately, vault-scale liquidity can be **lent** against overcollateralized
loan escrows:

1. A borrower locks ADA collateral in a **loan escrow** at the loan-desk script
   and mints a one-shot **loan note** in the same transaction. The escrow datum
   names the note's policy **and** asset name, so the position is identified by
   `(note_policy, token_name)` and the note can never be substituted.
2. **Repay** requires the borrower's signature and burns the exact loan note.
   It spends the escrow and the pool together, pays `principal + interest`
   into the pool, and returns the full collateral to the borrower.
3. After the loan deadline, **liquidate** burns the exact loan note without
   requiring the borrower's signature. It recovers `principal + interest`
   **from the collateral** and returns only the remainder to the borrower.
   The desk is ADA-only, so collateral is never seized beyond the debt.

All loan-desk value movement is gated by the contracts-library **Settings**
instance (`pause_protocol` gates new risk only) and by deterministic parameters
read from the same Settings datum on every spend. Interest is **snapshotted into
the escrow at open**, so later Settings changes cannot reprice a live loan.

## Actors

| Actor | Role |
|---|---|
| Issuer | Deploys the CIP-113 core and the bond, mints vault NFTs, optionally triggers committed claims/graduations, prefunds the coupon reserve. |
| Lender / holder | Deposits principal, receives the certificate, claims coupons, transfers the certificate, redeems coupons, graduates at maturity. |
| Borrower | Locks collateral + note, borrows ADA from the pool, repays (or is liquidated after the deadline). |
| Keeper | Anyone; may liquidate after the deadline. The debt is recovered from collateral; no keeper bounty in v1 (roadmap). |
| Admin | Owns the Settings instance: launches it, proposes/applies `pause_protocol` and rate/LTV/term changes. |

## Assets

- **Certificate** (`cipPolicy`, one-byte step name): the governed CIP-113 bond
  token. Minted only by the library issuance logic on a unit deposit; advances
  by burning the current name and minting the next on each claim.
- **Coupon `cNt`** (`cntPolicy`, decimal lovelace name): bearer claim worth
  exactly the amount in its name. Minted by the coupon policy on
  claim/graduation; burned at the vault to release ADA.
- **Vault NFT** (`vaultNftCs`): one per vault; authenticates the vault UTxO.
- **Loan note** (`loan_note` policy): one-shot NFT minted when a loan opens and
  burned exactly once when the escrow is spent. The escrow datum pins the note
  **policy id** and asset name.
- **Loan escrow ADA**: the borrower's collateral at the loan-desk script with an
  inline `LoanEscrowDatum`.

## Validators (Bondra's own, `on-chain/validators/bondra.ak`)

Parameters for both validators: `settings_policy` and `settings_token_name` —
the Settings NFT identity. The desk additionally takes `interval` (coupon
interval, POSIX ms). The Settings datum's `current` value is

```
ProtocolSettings {
  pause_protocol: Bool,
  interest_bps_per_step: Int,   // interest per coupon step, basis points (100 = 1%)
  max_ltv_bps: Int,             // max loan-to-value, basis points of collateral
  loan_term_steps: Int,         // loan term in coupon intervals
}
```

encoded enveloped as `Constr 0 [Constr 0 [Bool, Int, Int, Int]]` — the outer
single-field constructor is exactly the `Constr(0, [_])` shape the library's
`settings_typed` validator admits; the inner record is Bondra's settings.

### `loan_note` (minting policy)

Parameters: `token_name`, `utxo_ref` (the borrower's seed UTxO), `desk_hash`,
`settings_policy`, `settings_token_name`.

Redeemer: `NoteAction = Mint | Burn`. `Mint` requires:

- the seed UTxO is spent; exactly `+1` of `token_name` is minted;
- exactly one escrow output at the desk address, whose datum names **this
  policy** (`note_policy == policy_id`) and whose value equals its datum
  `collateral`;
- the escrow datum's `rate_bps`/`term_steps` equal the live Settings values and
  `opened_at` lies inside the transaction's finite validity range;
- the loan is sound: LTV bound, positive amounts, and debt at maturity
  (`principal + principal*rate_bps*term_steps/10_000`) ≤ collateral;
- the protocol is not paused (`pause_protocol == False`).

`Burn` requires exactly `-1` of `token_name` under this policy.

### `loan_desk` (spending validator — pool and escrows)

One script serves the pool and every escrow, dispatched by the inline datum
(`PoolDatum` = pool funds, `LoanEscrowDatum` = one borrower's lock-up). Sharing
an address lets each branch identify the other side from its own input's
address, so no validator parameter is self-referential.

Datum:

```
LoanEscrowDatum {
  borrower,          // payment key hash
  token_name,        // note asset name
  note_policy,       // note policy id (pinned at open)
  principal, collateral,
  opened_at,         // POSIX ms at open (must lie in the open tx's validity)
  rate_bps,          // Settings rate snapshotted at open
  term_steps,        // Settings term snapshotted at open
}
```

Redeemer: `Repay | Liquidate | Settle { note_policy, note_name } | Lend { note_policy, note_name }`.

**Exactly one escrow UTxO** may be created (Lend/Mint) or spent (Settle/Repay/
Liquidate) per transaction; `escrows_at` filters by desk address first and
returns the output together with its datum, so the value checked is the value
of the escrow the datum describes.

Pool branch (`PoolDatum`):

| Redeemer | Must hold |
|---|---|
| `Lend` | Not paused; the single escrow output is sound (rate/term match live Settings, `opened_at` in range, LTV and debt bounds, value == collateral); `+1` note minted under the policy the datum names; the redeemer's policy/name equal the datum's; pool delta == −principal. |
| `Settle` | The single escrow **input** at the desk names the same policy/name; `−1` note burned under that policy; pool delta == `debt_with(principal, datum.rate_bps, steps)` where steps use the transaction's **upper** validity bound, capped at `term_steps`. Pause does **not** gate settlement. |

Escrow branch (`LoanEscrowDatum`): the escrow input's value equals its datum
`collateral`; the note is burned under the datum's pinned policy; the pool
settles with the same upper-bound debt.

| Redeemer | Must hold |
|---|---|
| `Repay` | Borrower (`extra_signatories`) signed; pool settled; an output pays the **full collateral** back to the borrower. Available while paused. |
| `Liquidate` | Validity range entirely **after** `opened_at + term_steps*interval`; pool settled; an output pays `collateral − debt` to the borrower. The debt is recovered from the collateral. Available while paused. |

`steps_elapsed` fails without a finite **upper** bound and caps at the term.
The lower bound cannot lower accrued interest: a transaction with an upper bound
before the current time is not includable, and debt uses that upper bound.

### Settings (contracts-library)

Ships precompiled in `@contracts-library/meshjs`; driven from
`off-chain/src/settings.ts` (`launchSettings`, `proposePaused/apply`, rate
changes). A change takes two transactions (propose, then apply after
`applyDelay`).

In the browser's Preprod mode, the first successful Settings read seeds the
form. **Propose**, including **Propose pause** and **Propose unpause**, submits
one transaction and leaves the current terms in force. **Apply now** is a
separate signature and transaction, even with a zero configured delay. It
requires a pending proposal and chain time at or after its apply time. The
app reports Settings applied only after the Apply transaction is included and
a fresh Settings read reflects the proposed terms. A failed refresh leaves the
last successful read visible and disables writes until a fresh read succeeds.
Simulation Settings affect only the simulated ledger.

## Transactions

### Bond (library builders, `off-chain/src/bond.ts`)

| Flow | Effect |
|---|---|
| Create vault | Mints vault NFT, funds the coupon reserve + min-ADA. |
| Register bond | Registry insert of the bond's node (once). |
| Deposit | Principal → vault; certificate step 0 → depositor's PLB address. |
| Claim coupon | Advance step, mint `cNt(amount_k)` to holder. |
| Transfer | Certificate moves to a new holder stake. |
| Redeem coupon | Burn `cNt`, vault pays its named amount. |
| Graduate | At maturity: retire certificate, mint principal `cNt`. |

### Loan desk (`off-chain/src/loan.ts`)

| Flow | Effect |
|---|---|
| Open loan | Spend seed + pool (`Lend`), mint note `+1`, lock collateral with a snapshot datum, pool pays out principal. |
| Repay | Spend escrow (`Repay`) + pool (`Settle`), burn note, pool gains debt, borrower gets the full collateral. |
| Liquidate | After deadline: same settlement via `Liquidate`; the pool recovers the debt **from the collateral**, the borrower gets the remainder. |

## Invariants

1. **One note per loan.** Minting spends the parameterised seed UTxO, so a note
   can never be minted twice for the same loan (L1).
2. **Pinned note identity.** The escrow datum stores `(note_policy, token_name)`;
   Lend/Settle must use the same policy, and burns are checked against it.
   A look-alike token cannot close a loan (L2).
3. **Exact escrow binding.** At most one escrow is created or spent per
   transaction; its datum and its value come from the same desk output, so a
   decoy output elsewhere cannot satisfy the collateral check (L3).
4. **Debt is snapshotted and fully paid.** Rate/term are fixed at open; the pool
   gains exactly `principal + linear interest`, computed from the transaction's
   finite upper validity bound and capped at the term (L4).
5. **Liquidation recovers the debt.** Debt at maturity ≤ collateral is enforced
   at open; liquidation pays the pool the debt from the collateral and returns
   the remainder to the borrower (L5).
6. **Pause stops new risk only.** `Mint` and `Lend` are gated; `Repay`,
   `Settle` and `Liquidate` remain available (L6).
7. **Collateral only returns to its owner.** Repay (borrower-signed) and
   Liquidation (after the deadline) pay the datum's borrower credential (L7).
8. **LTV bound at open.** `principal * 10_000 <= collateral * max_ltv_bps` is
   checked by both the note and the pool; Settings LTV must be within 1..10 000
   bps (L8).
9. **Bond invariants (library).** Certificate ownership, one claim per step,
   burn-to-pay exactness, graduation integrity, deposit integrity, name
   monotonicity, vault identity — library spec §6 (I1–I10), inherited (L9).

## Threat model & assumptions

- **Vault solvency.** Coupons and principal are paid from the vault's reserve;
  deposits and top-ups fund it. Loans draw from the separate pool, so bond
  redemptions are never blocked by lending. A bond series is a prefunded
  instrument: the issuer/sponsor must fund the reserve for the full schedule.
- **Settings trust.** Whoever controls the Settings instance can pause new risk
  and change parameters for **new** loans. Live loans keep their snapshot rate
  and term, so debt cannot be repriced. Pause never blocks exits.
- **No oracle.** The desk is ADA-only with deterministic parameters; there is no
  price feed to manipulate and no bad-debt auction. Liquidation does not seize
  the whole lock-up; it recovers the debt from it.
- **Rate snapshot.** A loan's rate is fixed at open by the datum; if Settings
  changes, the change is visible on chain and applies only to new loans.
- **Keeper incentive.** v1 has no liquidation bounty; the pool recovers the
  debt, and the keeper pays only the transaction fee. A bounty is roadmap work.
- **Library beta.** `@contracts-library/meshjs` 0.2.0 and
  `contracts-library-aiken` v0.2.0 are pre-release and not audited; the CIP-113
  core scripts are vendored from `cardano-foundation/cip113-programmable-tokens`
  by the library's e2e tooling (see `off-chain/src/cip113/`). Script hashes are
  printed by `just settings-init` / the CLI status and must be re-verified after
  any version bump.

## Out of scope

- Multi-asset collateral and oracle-priced LTV (ADA-only by design).
- Partial repayments, refinancing, secondary loan-note trading.
- Governance beyond Settings (DAO proposals over parameters are roadmap).
- Keeper bounties and bad-debt auctions (v1 recovers from collateral).
