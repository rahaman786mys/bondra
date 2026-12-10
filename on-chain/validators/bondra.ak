use aiken/builtin.{un_constr_data}
use aiken/collection/dict
use aiken/collection/list
use aiken/interval.{Finite, between, is_entirely_after}
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{
  AssetName, Assets, PolicyId, from_asset, from_lovelace, lovelace_of,
  quantity_of, tokens as assets_tokens_of,
}
use contracts_library/settings/types.{SettingsDatum}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use helpers.{
  live_settings, mock_input, mock_output_reference, mock_script_output,
  mock_settings_input, test_borrower, test_desk_hash, test_policy_id,
  test_settings_policy, test_settings_token_name, test_token_name, with_settings,
}
use protocol_settings

// Bondra loan desk — see ../spec/bondra.md for the full specification.
//
//   * `loan_desk` — one script for the pool and every escrow, dispatched by
//     datum. Pool UTxOs carry `PoolDatum`; escrows carry `LoanEscrowDatum`.
//     Sharing one address lets each branch identify the other side by its own
//     input's address, so no script-hash parameter is self-referential.
//   * `loan_note` — one-shot minting policy per loan (seed UTxO + desk hash +
//     Settings identity). Mint requires a live protocol and a sound escrow
//     output at the desk; burn is always exactly -1.
//
// Security invariants (spec L1–L9):
//   * A loan is identified by (note_policy, token_name) stored in the escrow
//     datum; burns are pinned to that policy, so a look-alike token cannot
//     close someone else's loan.
//   * Exactly one escrow UTxO may be created or spent per transaction, and its
//     datum and value are read from the same output at the desk address.
//   * Interest uses the transaction's *upper* validity bound (the lower bound
//     can be backdated); rate/term are snapshotted at open so Settings changes
//     cannot reprice a live loan.
//   * `opened_at` must lie inside the open transaction's finite validity range.
//   * Pause stops new risk (mint/lend) only; repay, settlement and liquidation
//     always remain available.
//   * Liquidation recovers the debt from the collateral and returns the
//     remainder; the open-time bound guarantees debt never exceeds collateral.

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/// Inline datum of every loan-desk UTxO.
pub type DeskDatum {
  PoolDatum
  LoanEscrowDatum {
    /// The borrower's verification-key hash (payment credential).
    borrower: ByteArray,
    /// The loan-note asset name (token name of the note NFT).
    token_name: ByteArray,
    /// The loan-note policy id this loan is bound to (pinned at open).
    note_policy: PolicyId,
    /// Amount borrowed from the pool, in lovelace.
    principal: Int,
    /// Collateral locked in the escrow, in lovelace.
    collateral: Int,
    /// POSIX ms at open. Interest steps and the deadline derive from it.
    opened_at: Int,
    /// Settings rate snapshotted at open (basis points per coupon step).
    rate_bps: Int,
    /// Settings term snapshotted at open (coupon steps).
    term_steps: Int,
  }
}

/// Redeemer for the loan-desk spend (pool and escrow branches).
pub type DeskAction {
  Repay
  Liquidate
  Settle { note_policy: PolicyId, note_name: ByteArray }
  Lend { note_policy: PolicyId, note_name: ByteArray }
}

/// Redeemer for the loan-note minting policy.
pub type NoteAction {
  Mint
  Burn
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn signed_by(tx: Transaction, key_hash: ByteArray) -> Bool {
  list.any(tx.extra_signatories, fn(sig) { sig == key_hash })
}

/// The single minted/burned pair under `policy_id`, or fail.
fn expect_single(mint: Assets, policy_id: PolicyId) -> (AssetName, Int) {
  expect [Pair(asset_name, amount)] =
    mint |> assets_tokens_of(policy_id) |> dict.to_pairs()
  (asset_name, amount)
}

/// Interest steps at the transaction's **upper** validity bound, capped at the
/// loan term. The upper bound must be finite: a payer cannot lower it below
/// the current time (the node would reject the transaction), so accrued
/// interest cannot be understated.
fn steps_elapsed(tx: Transaction, opened_at: Int, interval: Int, term_steps: Int) -> Int {
  let Transaction { validity_range, .. } = tx
  expect Finite(upper) = validity_range.upper_bound.bound_type
  if upper <= opened_at {
    0
  } else {
    let steps = (upper - opened_at) / interval
    if steps > term_steps { term_steps } else { steps }
  }
}

/// The deadline in POSIX ms.
fn deadline(opened_at: Int, interval: Int, term_steps: Int) -> Int {
  opened_at + term_steps * interval
}

/// True iff `opened_at` lies inside the transaction's finite validity range,
/// so a builder cannot claim a far-future start that never accrues interest.
fn opened_at_in_range(tx: Transaction, opened_at: Int) -> Bool {
  let Transaction { validity_range, .. } = tx
  when validity_range.lower_bound.bound_type is {
    Finite(lower) ->
      when validity_range.upper_bound.bound_type is {
        Finite(upper) -> lower <= opened_at && opened_at <= upper
        _ -> False
      }
    _ -> False
  }
}

/// The datum of a desk UTxO, or None. `expect` on the empty-field constructor
/// (PoolDatum) tails an empty field list and traps on-chain, so decode by
/// constructor index: ctor 0 is PoolDatum, ctor 1 has eight known fields.
fn desk_datum_of(output: Output) -> Option<DeskDatum> {
  when output.datum is {
    InlineDatum(data) -> {
      let constr = un_constr_data(data)
      let constr_index = constr.1st
      let fields = constr.2nd
      when constr_index is {
        0 -> Some(PoolDatum)
        1 -> {
          expect [borrower, token_name, note_policy, principal, collateral, opened_at, rate_bps, term_steps] =
            fields
          expect borrower: ByteArray = borrower
          expect token_name: ByteArray = token_name
          expect note_policy: ByteArray = note_policy
          expect principal: Int = principal
          expect collateral: Int = collateral
          expect opened_at: Int = opened_at
          expect rate_bps: Int = rate_bps
          expect term_steps: Int = term_steps
          Some(
            LoanEscrowDatum {
              borrower,
              token_name,
              note_policy,
              principal,
              collateral,
              opened_at,
              rate_bps,
              term_steps,
            },
          )
        }
        _ -> None
      }
    }
    _ -> None
  }
}

fn is_pool_datum(datum: DeskDatum) -> Bool {
  when datum is {
    PoolDatum -> True
    _ -> False
  }
}

/// Every escrow UTxO at the desk address `hash`, with its decoded datum.
/// Address is checked first: a malformed UTxO elsewhere never aborts the scan
/// and cannot masquerade as an escrow.
fn escrows_at(outputs: List<Output>, hash: ByteArray) -> List<(Output, DeskDatum)> {
  list.filter_map(
    outputs,
    fn(out) {
      when out.address.payment_credential is {
        Script(h) ->
          if h == hash {
            when desk_datum_of(out) is {
              Some(datum) ->
                when datum is {
                  LoanEscrowDatum { .. } -> Some((out, datum))
                  _ -> None
                }
              None -> None
            }
          } else {
            None
          }
        _ -> None
      }
    },
  )
}

/// Exactly one escrow at the desk, or fail. Datum and value describe the same
/// output, closing the decoy-output gap.
fn expect_single_escrow(outputs: List<Output>, hash: ByteArray) -> (Output, DeskDatum) {
  expect [pair] = escrows_at(outputs, hash)
  let (out, datum) = pair
  (out, datum)
}

/// Lovelace at script `hash` carrying a `PoolDatum`.
fn pool_lovelace(outputs: List<Output>, hash: ByteArray) -> Int {
  list.foldr(
    outputs,
    0,
    fn(out, acc) {
      let based =
        when out.address.payment_credential is {
          Script(h) ->
            if h == hash {
              when desk_datum_of(out) is {
                Some(datum) -> is_pool_datum(datum)
                None -> False
              }
            } else {
              False
            }
          _ -> False
        }
      if based { acc + lovelace_of(out.value) } else { acc }
    },
  )
}

/// Net pool movement at the desk address (escrows excluded by their datum).
fn pool_delta(tx: Transaction, hash: ByteArray) -> Int {
  let Transaction { inputs, outputs, .. } = tx
  let spent = pool_lovelace(list.map(inputs, fn(i) { i.output }), hash)
  pool_lovelace(outputs, hash) - spent
}

/// The spend validator's own input.
fn own_input(tx: Transaction, own_ref: OutputReference) -> Input {
  expect Some(input) =
    list.find(tx.inputs, fn(i) { i.output_reference == own_ref })
  input
}

/// True iff some output pays at least `amount` lovelace to the borrower's
/// payment credential (stake credential unconstrained).
fn pays_borrower(tx: Transaction, borrower: ByteArray, amount: Int) -> Bool {
  list.any(
    tx.outputs,
    fn(out) {
      when out.address.payment_credential is {
        VerificationKey(hash) ->
          hash == borrower && lovelace_of(out.value) >= amount
        _ -> False
      }
    },
  )
}

/// True iff the mint field burns exactly -1 under the *pinned* policy and that
/// policy's token map holds only that asset.
fn note_burned(tx: Transaction, note_policy: PolicyId, token_name: ByteArray) -> Bool {
  quantity_of(tx.mint, note_policy, token_name) == -1 &&
    dict.size(assets_tokens_of(tx.mint, note_policy)) == 1
}

/// Shared sanity, LTV and debt-recoverability bounds.
fn loan_sound(
  principal: Int,
  collateral: Int,
  rate_bps: Int,
  term_steps: Int,
  settings: protocol_settings.ProtocolSettings,
) -> Bool {
  principal > 0 && collateral > 0 && rate_bps >= 0 && term_steps > 0 &&
    settings.max_ltv_bps >= 1 && settings.max_ltv_bps <= 10_000 &&
    principal * 10_000 <= collateral * settings.max_ltv_bps &&
    // Debt at maturity must not exceed the collateral, so liquidation always
    // has funds to recover the debt from.
    principal + protocol_settings.interest_with(principal, rate_bps, term_steps) <=
      collateral
}

// ---------------------------------------------------------------------------
// loan_note — one-shot minting policy
// ---------------------------------------------------------------------------

validator loan_note(
  token_name: ByteArray,
  utxo_ref: OutputReference,
  desk_hash: ByteArray,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  mint(rdmr: NoteAction, policy_id: PolicyId, tx: Transaction) {
    let (asset_name, amount) = expect_single(tx.mint, policy_id)
    when rdmr is {
      Mint -> {
        let settings =
          protocol_settings.read(tx, settings_policy, settings_token_name)
        expect Some(_seed) =
          list.find(tx.inputs, fn(i) { i.output_reference == utxo_ref })
        let (escrow_out, escrow_datum) = expect_single_escrow(tx.outputs, desk_hash)
        when escrow_datum is {
          LoanEscrowDatum {
            token_name: datum_token,
            note_policy,
            principal,
            collateral,
            opened_at,
            rate_bps,
            term_steps,
            ..
          } ->
            amount == 1 && asset_name == token_name &&
              !settings.pause_protocol &&
              datum_token == token_name &&
              // The escrow must name *this* policy; a look-alike token under
              // another policy can never back a loan.
              note_policy == policy_id &&
              rate_bps == settings.interest_bps_per_step &&
              term_steps == settings.loan_term_steps &&
              opened_at_in_range(tx, opened_at) &&
              loan_sound(principal, collateral, rate_bps, term_steps, settings) &&
              lovelace_of(escrow_out.value) == collateral
          _ -> False
        }
      }
      Burn -> amount == -1 && asset_name == token_name
    }
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------------------
// loan_desk — pool + escrow (datum-dispatched)
// ---------------------------------------------------------------------------

validator loan_desk(
  interval: Int,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  spend(
    datum: Option<DeskDatum>,
    redeemer: DeskAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    let settings =
      protocol_settings.read(tx, settings_policy, settings_token_name)
    let own = own_input(tx, own_ref)
    expect Script(desk_hash) = own.output.address.payment_credential
    when datum is {
      PoolDatum ->
        when redeemer is {
          Lend { note_policy, note_name } -> {
            let (escrow_out, escrow_datum) =
              expect_single_escrow(tx.outputs, desk_hash)
            when escrow_datum is {
              LoanEscrowDatum {
                token_name: datum_token,
                note_policy: datum_policy,
                principal,
                collateral,
                opened_at,
                rate_bps,
                term_steps,
                ..
              } ->
                !settings.pause_protocol &&
                  note_policy == datum_policy &&
                  quantity_of(tx.mint, note_policy, note_name) == 1 &&
                  note_name == datum_token &&
                  rate_bps == settings.interest_bps_per_step &&
                  term_steps == settings.loan_term_steps &&
                  opened_at_in_range(tx, opened_at) &&
                  loan_sound(principal, collateral, rate_bps, term_steps, settings) &&
                  lovelace_of(escrow_out.value) == collateral &&
                  pool_delta(tx, desk_hash) == -principal
              _ -> False
            }
          }
          Settle { note_policy, note_name } -> {
            let Transaction { inputs, .. } = tx
            let (_escrow_in, escrow_datum) =
              expect_single_escrow(list.map(inputs, fn(i) { i.output }), desk_hash)
            when escrow_datum is {
              LoanEscrowDatum {
                token_name: datum_token,
                note_policy: datum_policy,
                principal,
                opened_at,
                rate_bps,
                term_steps,
                ..
              } ->
                note_policy == datum_policy &&
                  quantity_of(tx.mint, note_policy, note_name) == -1 &&
                  note_name == datum_token &&
                  pool_delta(tx, desk_hash) ==
                    protocol_settings.debt_with(
                      principal,
                      rate_bps,
                      steps_elapsed(tx, opened_at, interval, term_steps),
                    )
              _ -> False
            }
          }
          _ -> False
        }
      LoanEscrowDatum {
        borrower,
        token_name,
        note_policy,
        principal,
        collateral,
        opened_at,
        rate_bps,
        term_steps,
      } -> {
        let debt =
          protocol_settings.debt_with(
            principal,
            rate_bps,
            steps_elapsed(tx, opened_at, interval, term_steps),
          )
        let collateral_in = lovelace_of(own.output.value)
        let burned = note_burned(tx, note_policy, token_name)
        let pool_settled = pool_delta(tx, desk_hash) == debt
        let repay_ok =
          collateral_in == collateral &&
            pool_settled &&
            pays_borrower(tx, borrower, collateral) &&
            burned
        let liquidate_ok =
          collateral_in == collateral &&
            debt <= collateral &&
            pool_settled &&
            pays_borrower(tx, borrower, collateral - debt) &&
            burned
        when redeemer is {
          Repay -> signed_by(tx, borrower) && repay_ok
          Liquidate -> {
            let due = deadline(opened_at, interval, term_steps)
            liquidate_ok && is_entirely_after(tx.validity_range, due)
          }
          _ -> False
        }
      }
    }
  }

  else(_) {
    fail
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

const interval_ms = 60_000

const loan_token = test_token_name

/// A look-alike policy id used to prove the note identity is pinned.
const fake_policy: ByteArray =
  #"44444444444444444444444444444444444444444444444444444444"

fn live() -> protocol_settings.ProtocolSettings {
  live_settings
}

fn paused_settings() -> protocol_settings.ProtocolSettings {
  protocol_settings.ProtocolSettings {
    pause_protocol: True,
    interest_bps_per_step: 100,
    max_ltv_bps: 5000,
    loan_term_steps: 4,
  }
}

fn loan_datum() -> DeskDatum {
  LoanEscrowDatum {
    borrower: test_borrower,
    token_name: loan_token,
    note_policy: test_policy_id,
    principal: 1_000_000,
    collateral: 2_000_000,
    opened_at: 1_000_000,
    rate_bps: 100,
    term_steps: 4,
  }
}

fn wrong_policy_datum() -> DeskDatum {
  LoanEscrowDatum {
    borrower: test_borrower,
    token_name: loan_token,
    note_policy: fake_policy,
    principal: 1_000_000,
    collateral: 2_000_000,
    opened_at: 1_000_000,
    rate_bps: 100,
    term_steps: 4,
  }
}

fn desk_output(datum: DeskDatum, value: Int) -> Output {
  Output {
    ..mock_script_output(test_desk_hash, from_lovelace(value)),
    datum: InlineDatum(datum),
  }
}

fn desk_input(index: Int, datum: DeskDatum, value: Int) -> Input {
  Input {
    output_reference: mock_output_reference(index),
    output: desk_output(datum, value),
  }
}

fn mint_tx(amount: Int) -> Transaction {
  Transaction {
    ..placeholder,
    mint: from_asset(test_policy_id, test_token_name, amount),
  }
}

fn borrower_output(amount: Int) -> Output {
  Output {
    address: manual_borrower_address(),
    value: from_lovelace(amount),
    datum: NoDatum,
    reference_script: None,
  }
}

fn manual_borrower_address() -> Address {
  Address {
    payment_credential: VerificationKey(test_borrower),
    stake_credential: None,
  }
}

/// Close transaction: escrow + pool spent, pool continuation and collateral
/// release created, note burned, validity `[lower, upper]`.
fn settles_tx(pool_in: Int, pool_out: Int, lower: Int, upper: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      desk_input(0, loan_datum(), 2_000_000),
      desk_input(1, PoolDatum, pool_in),
    ],
    outputs: [desk_output(PoolDatum, pool_out), borrower_output(2_000_000)],
    mint: from_asset(test_policy_id, test_token_name, -1),
    validity_range: between(lower, upper),
    extra_signatories: [test_borrower],
  }
}

/// Open transaction: seed spent, pool lent against, escrow + pool
/// continuation created, note minted, validity contains `opened_at`.
fn opens_tx(pool_in: Int, pool_out: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      mock_input(mock_output_reference(0)),
      desk_input(1, PoolDatum, pool_in),
    ],
    outputs: [
      desk_output(loan_datum(), 2_000_000),
      desk_output(PoolDatum, pool_out),
    ],
    mint: from_asset(test_policy_id, test_token_name, 1),
    validity_range: between(940_000, 1_000_000),
    extra_signatories: [test_borrower],
  }
}

fn run_desk(
  datum: DeskDatum,
  rdmr: DeskAction,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  loan_desk.spend(
    interval_ms,
    test_settings_policy,
    test_settings_token_name,
    Some(datum),
    rdmr,
    own_ref,
    tx,
  )
}

fn run_pool_settle(tx: Transaction) -> Bool {
  run_desk(
    PoolDatum,
    Settle {
      note_policy: test_policy_id,
      note_name: test_token_name,
    },
    mock_output_reference(1),
    tx,
  )
}

fn run_pool_lend(tx: Transaction) -> Bool {
  run_desk(
    PoolDatum,
    Lend {
      note_policy: test_policy_id,
      note_name: test_token_name,
    },
    mock_output_reference(1),
    tx,
  )
}

fn run_escrow(tx: Transaction, rdmr: DeskAction) -> Bool {
  run_desk(loan_datum(), rdmr, mock_output_reference(0), tx)
}

fn run_note_mint(tx: Transaction) -> Bool {
  loan_note.mint(
    test_token_name,
    mock_output_reference(0),
    test_desk_hash,
    test_settings_policy,
    test_settings_token_name,
    Mint,
    test_policy_id,
    tx,
  )
}

fn run_note_burn(tx: Transaction) -> Bool {
  loan_note.mint(
    test_token_name,
    mock_output_reference(0),
    test_desk_hash,
    test_settings_policy,
    test_settings_token_name,
    Burn,
    test_policy_id,
    tx,
  )
}

test success_mint_and_lend() {
  let tx = opens_tx(5_000_000, 4_000_000) |> with_settings(live())
  run_note_mint(tx) && run_pool_lend(tx)
}

test fail_mint_and_lend_when_paused() fail {
  let tx = opens_tx(5_000_000, 4_000_000) |> with_settings(paused_settings())
  run_note_mint(tx) && run_pool_lend(tx)
}

test fail_lend_when_pool_pays_out_wrong_amount() fail {
  let tx = opens_tx(5_000_000, 4_500_000) |> with_settings(live())
  run_pool_lend(tx)
}

test fail_lend_with_underfunded_escrow_decoy() fail {
  // Real escrow at the desk holds 1 ADA while its datum says 2 ADA; a decoy
  // output at the borrower's address carries an escrow datum and 2 ADA.
  // Datum and value must come from the same desk output.
  let underfunded = desk_output(loan_datum(), 1_000_000)
  let decoy = Output {
    address: manual_borrower_address(),
    value: from_lovelace(2_000_000),
    datum: InlineDatum(loan_datum()),
    reference_script: None,
  }
  let tx =
    Transaction {
      ..opens_tx(5_000_000, 4_000_000),
      outputs: [underfunded, decoy, desk_output(PoolDatum, 4_000_000)],
    }
      |> with_settings(live())
  run_pool_lend(tx)
}

test fail_mint_when_escrow_names_a_lookalike_policy() fail {
  let tx =
    Transaction {
      ..opens_tx(5_000_000, 4_000_000),
      outputs: [
        desk_output(wrong_policy_datum(), 2_000_000),
        desk_output(PoolDatum, 4_000_000),
      ],
    }
      |> with_settings(live())
  run_note_mint(tx)
}

test fail_lend_when_rate_snapshot_differs_from_settings() fail {
  let stale = LoanEscrowDatum {
    borrower: test_borrower,
    token_name: loan_token,
    note_policy: test_policy_id,
    principal: 1_000_000,
    collateral: 2_000_000,
    opened_at: 1_000_000,
    rate_bps: 200,
    term_steps: 4,
  }
  let tx =
    Transaction {
      ..opens_tx(5_000_000, 4_000_000),
      outputs: [desk_output(stale, 2_000_000), desk_output(PoolDatum, 4_000_000)],
    }
      |> with_settings(live())
  run_pool_lend(tx)
}

test fail_open_when_opened_at_outside_validity() fail {
  let far_future = LoanEscrowDatum {
    borrower: test_borrower,
    token_name: loan_token,
    note_policy: test_policy_id,
    principal: 1_000_000,
    collateral: 2_000_000,
    opened_at: 9_000_000,
    rate_bps: 100,
    term_steps: 4,
  }
  let tx =
    Transaction {
      ..opens_tx(5_000_000, 4_000_000),
      outputs: [
        desk_output(far_future, 2_000_000),
        desk_output(PoolDatum, 4_000_000),
      ],
    }
      |> with_settings(live())
  run_pool_lend(tx)
}

test fail_mint_note_without_seed() fail {
  let tx =
    Transaction {
      ..opens_tx(5_000_000, 4_000_000),
      inputs: [desk_input(1, PoolDatum, 5_000_000)],
    }
      |> with_settings(live())
  run_note_mint(tx)
}

test success_burn_note() {
  run_note_burn(mint_tx(-1))
}

test fail_burn_note_wrong_amount() fail {
  run_note_burn(mint_tx(-2))
}

// opened_at = 1_000_000, interval = 60_000, term = 4 steps, rate 1%/step.
// Upper bound = opened_at + 2 steps: interest 2% = 20_000; debt 1_020_000.
// The lower bound is deliberately ancient: interest must follow the upper bound.
test success_repay_settles_pool_and_escrow() {
  let upper = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_020_000, 0, upper)
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

test fail_repay_lowballs_the_lower_bound() fail {
  let upper = 1_000_000 + interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_000_000, 0, upper)
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

test fail_repay_underpays_debt() fail {
  let upper = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_000_000, 0, upper)
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

test success_repay_while_paused() {
  // Pause stops new risk only: exits must always be available.
  let upper = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_020_000, 0, upper)
      |> with_settings(paused_settings())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

// Deadline = 1_240_000. Lower bound 1_240_001 is entirely after it; interest
// caps at term (4%) → debt 1_040_000. Liquidation pays the pool from the
// collateral and returns the 960_000 remainder to the borrower.
test success_liquidate_recovers_debt() {
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        desk_input(0, loan_datum(), 2_000_000),
        desk_input(1, PoolDatum, 5_000_000),
      ],
      outputs: [
        desk_output(PoolDatum, 5_000_000 + 1_040_000),
        borrower_output(960_000),
      ],
      mint: from_asset(test_policy_id, test_token_name, -1),
      validity_range: between(1_240_001, 1_300_000),
      extra_signatories: [test_borrower],
    }
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Liquidate)
}

test fail_liquidate_at_the_deadline() fail {
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        desk_input(0, loan_datum(), 2_000_000),
        desk_input(1, PoolDatum, 5_000_000),
      ],
      outputs: [
        desk_output(PoolDatum, 5_000_000 + 1_040_000),
        borrower_output(960_000),
      ],
      mint: from_asset(test_policy_id, test_token_name, -1),
      validity_range: between(1_240_000, 1_300_000),
      extra_signatories: [test_borrower],
    }
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Liquidate)
}

test fail_liquidate_before_deadline() fail {
  let upper = 1_000_000 + 2 * interval_ms
  let tx =
    Transaction {
      ..settles_tx(5_000_000, 5_000_000 + 1_020_000, 0, upper),
      outputs: [
        desk_output(PoolDatum, 5_000_000 + 1_020_000),
        borrower_output(980_000),
      ],
    }
      |> with_settings(live())
  run_escrow(tx, Liquidate)
}

test fail_settle_without_settings_reference() fail {
  let upper = 1_000_000 + 2 * interval_ms
  let tx = settles_tx(5_000_000, 5_000_000 + 1_020_000, 0, upper)
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

// ---------------------------------------------------------------------------
// Data-cast probes (raw-Data paths the typed fixtures bypass)
// ---------------------------------------------------------------------------

fn settings_current_data(settings: protocol_settings.ProtocolSettings) -> Data {
  let input = mock_settings_input(settings)
  expect InlineDatum(datum_data) = input.output.datum
  expect settings_datum: SettingsDatum = datum_data
  settings_datum.current
}

test probe_cast_pool_datum() {
  let pool_data: Data = PoolDatum
  expect datum: DeskDatum = pool_data
  datum == PoolDatum
}

test probe_cast_escrow_datum() {
  let datum_data: Data = loan_datum()
  expect datum: DeskDatum = datum_data
  datum == loan_datum()
}

test probe_cast_settings_envelope() {
  let current = settings_current_data(live())
  expect envelope: protocol_settings.ProtocolSettingsEnvelope = current
  envelope.settings == live()
}

test probe_cast_settings_datum() {
  let input = mock_settings_input(live())
  expect InlineDatum(datum_data) = input.output.datum
  expect _: SettingsDatum = datum_data
  True
}

test probe_settings_read() {
  let tx =
    Transaction { ..placeholder, reference_inputs: [mock_settings_input(live())] }
  protocol_settings.read(tx, test_settings_policy, test_settings_token_name) == live()
}

test probe_desk_datum_of_foreign_output() {
  let foreign = mock_input(mock_output_reference(2)).output
  desk_datum_of(foreign) == None
}

test probe_desk_datum_of_decodes() {
  let pool_out = desk_output(PoolDatum, 5_000_000)
  let escrow_out = desk_output(loan_datum(), 2_000_000)
  desk_datum_of(pool_out) == Some(PoolDatum) &&
    desk_datum_of(escrow_out) == Some(loan_datum())
}
