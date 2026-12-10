# Security review & hardening

Bondra's loan desk was reviewed against concrete attack ideas before the final
submission. Every item below is either fixed, with a regression test in
`on-chain/validators/bondra.ak`, or explicitly documented as a limitation.

This is **not a third-party audit**. The contracts-library is beta and
unaudited; do not deploy with real value without an audit.

## Findings and status

| # | Issue | Status | Where the fix lives |
|---|---|---|---|
| 1 | **Liquidation had no rational keeper and returned the full collateral** — someone had to fund the debt from their own pocket while the borrower kept everything. | **Fixed.** Liquidation recovers `principal + interest` from the collateral and returns only `collateral − debt`; the open-time bound guarantees debt ≤ collateral. | `bondra.ak` escrow branch; tests `success_liquidate_recovers_debt`, `fail_liquidate_at_the_deadline`, `fail_liquidate_before_deadline` |
| 2 | **Decoy escrow output** — the collateral value was read from any output carrying an escrow datum, not the desk escrow whose datum set the LTV. | **Fixed.** `escrows_at` filters by desk address first and returns **(output, datum)**; `expect_single_escrow` requires exactly one. The value checked is the value the datum describes. | `bondra.ak` helpers + `Lend`/`Mint`; test `fail_lend_with_underfunded_escrow_decoy` |
| 3 | **Note identity was not pinned** — burns were accepted under any policy with the same asset name, so a look-alike token could close a loan. | **Fixed (fund-safety).** `LoanEscrowDatum` stores `note_policy`; `Lend`/`Settle` require the redeemer's policy to equal it, burns are checked under it, and `loan_note.Mint` requires `note_policy == policy_id`. Residual provenance gap disclosed under *Residual risks*: the desk cannot prove the policy is a genuine `loan_note` instance. | `bondra.ak` datum + branches; test `fail_mint_when_escrow_names_a_lookalike_policy` |
| 4 | **Interest could be evaded with the validity lower bound** — a payer set an old lower bound and owed zero steps. | **Fixed.** `steps_elapsed` uses the **upper** bound, requires it to be finite, and caps at the term. A transaction whose upper bound precedes the current time is not includable. | `bondra.ak` `steps_elapsed`, `Settle`, `Repay`, `Liquidate`; test `fail_repay_lowballs_the_lower_bound` |
| 5 | **`opened_at` was unvalidated** — a far-future start would never accrue interest or reach a deadline. | **Fixed.** `opened_at` must lie inside the open transaction's finite validity range (checked by both `Mint` and `Lend`). | `bondra.ak` `opened_at_in_range`; test `fail_open_when_opened_at_outside_validity` |
| 6 | **Rate-at-close admin risk** — debt used the *current* Settings rate, so a rate change repriced live loans. | **Fixed.** `rate_bps` and `term_steps` are snapshotted into the escrow at open; open requires them to equal live Settings; debt is computed from the snapshot. Settings changes apply only to new loans. | `bondra.ak` datum + `loan_sound`; test `fail_lend_when_rate_snapshot_differs_from_settings` |
| 7 | **Pause trapped exits** — `Repay` and `Settle` were gated, so a pause froze settlement and liquidation until unpause. | **Fixed (on-chain and UI).** Pause gates `Mint`/`Lend` only; `Repay`, `Settle`, `Liquidate` always work. The live and demo loan screens keep repayment/liquidation enabled while paused. | `bondra.ak` branches; test `success_repay_while_paused`; `ui/src/screens/Loans.tsx`, `ui/src/lib/demo.ts` |
| 8 | **Fragmented pool could not fund a loan** — the builder picked the single largest pool UTxO. | **Fixed (off-chain).** Builders spend the whole pool and create one continuation. | `off-chain/src/loan.ts`; proven on preprod with a split pool |
| 9 | **LTV/rate sanity** — negative rates or out-of-range LTV could make debt < principal or near-100% LTV. | **Fixed.** `loan_sound` requires `1 ≤ max_ltv_bps ≤ 10_000`, `rate_bps ≥ 0`, `term_steps > 0`, and debt at maturity ≤ collateral. | `bondra.ak` `loan_sound` |
| 10 | **Keeper bounty** — v1 pays no liquidation bounty; the pool recovers the debt, the keeper pays only the fee. | **Accepted limitation (roadmap).** Documented in the spec and pitch. | `spec/bondra.md` |
| 11 | **Seed and note-record coupling** — the UI derived the note policy from one UTxO while the builder independently picked the first payer UTxO, and records were keyed by label. A mismatch would mint a note nobody can burn; a reused name would overwrite the earlier loan's record. | **Fixed.** `openLoan` now takes the caller's `seed` and fails if that UTxO is gone, so derivation and spend use the same out-ref. Browser and CLI note records are keyed by the full asset unit; legacy records are migrated on read and disambiguated by token hex. | `off-chain/src/loan.ts`, `ui/src/lib/chain.ts`, `off-chain/src/cli.ts` |
| 12 | **Provider key could reach the browser** — `ui-config` wrote the Blockfrost/Demeter URL (key in the hostname) into public `deployment.json`, and `preprod-config` wrote the project id. | **Fixed.** Both write only proxy paths (`/blockfrost`, `/koios`); the Blockfrost key is injected by the Vite dev/preview server from `ui/.env` and never appears in the public file or the bundle. Verified with a dummy key: the upstream saw a project token while the public file stayed key-free. | `ui/scripts/preprod-config.mjs`, `ui/vite.config.ts`, `off-chain/src/cli.ts` |

## Invariants covered by tests

`aiken check` runs 25 checks, including:

- `success_mint_and_lend`, `fail_mint_and_lend_when_paused`
- `fail_lend_when_pool_pays_out_wrong_amount`
- `fail_lend_with_underfunded_escrow_decoy`
- `fail_mint_when_escrow_names_a_lookalike_policy`
- `fail_lend_when_rate_snapshot_differs_from_settings`
- `fail_open_when_opened_at_outside_validity`
- `success_repay_settles_pool_and_escrow`, `fail_repay_lowballs_the_lower_bound`, `fail_repay_underpays_debt`
- `success_repay_while_paused`
- `success_liquidate_recovers_debt`, `fail_liquidate_at_the_deadline`, `fail_liquidate_before_deadline`
- raw-`Data` cast probes for the settings envelope and desk datum

The Yaci devnet suite (`.github/workflows/ci.yml`, `CARDANO_INIT_REQUIRE_DEVNET=1`)
repeats the real transaction flow on a running node.

## Residual risks

- **Library beta:** the CIP-113 vault, issuance and Settings validators ship with
  contracts-library 0.2.0 and are not audited.
- **Settings authority:** a single key controls pause and parameter changes
  (propose → delay → apply). A multisig is roadmap work.
- **ADA-only desk:** no oracle, no multi-asset collateral, no bad-debt auction.
- **Note provenance is not proven on-chain.** Each loan's `loan_note` policy is
  parameterised by a per-loan seed UTxO, so its policy id cannot be derived
  inside the desk validator; the escrow pins whatever policy the opener chose,
  and `loan_note.Mint` enforces self-consistency (`note_policy == policy_id`,
  one-shot seed). A borrower can therefore open a loan whose note was minted
  under a policy they control instead of `loan_note`. There is **no fund risk**
  — the note is still burned and re-minted only by its holder, and every LTV,
  debt-at-maturity and pool-movement bound still applies — but a market that
  resells notes cannot assume they came from `loan_note`. A production design
  would pin one series-wide policy (pool datum or derivation check) instead of
  a per-loan policy.
- **Strict datum decoding is roadmap.** `desk_datum_of` treats any constructor-0
  datum as `PoolDatum` without checking its fields. A malformed `Constr 0 [..]`
  output would be counted as pool value by the accounting helpers yet is
  unspendable (the typed datum fails to decode on spend), and a malformed
  constructor-1 datum aborts a transaction that includes it. No fund path was
  found: every pool movement is still paid for by inputs, and unspendable
  UTxOs only lock their creator's own ADA. A production release should reject
  non-empty constructor-0 fields and non-8-field constructor-1 datums.
- **No external audit:** the tests prove the listed invariants, not the absence
  of all bugs.

Report security issues to the repository owner; do not test against mainnet or
public testnets with third-party funds.
