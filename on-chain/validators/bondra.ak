use aiken/builtin.{un_constr_data}
use aiken/collection/dict
use aiken/collection/list
use aiken/interval.{Finite, after, is_entirely_after}
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{
  AssetName, Assets, PolicyId, from_asset, from_lovelace, lovelace_of,
  quantity_of, to_pairs, tokens as assets_tokens_of,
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
// Two validators, all loan-desk value movement gated by the
// contracts-library Settings instance (read as a reference input via
// `protocol_settings.read`):
//
//   * `loan_desk` — one script for the pool and every escrow, dispatched by
//     datum. Pool UTxOs carry the `PoolDatum` datum; escrow UTxOs carry a
//     `LoanEscrowDatum`. Sharing one address lets each branch identify the
//     other side by its own input's address (extracted from `own_input`),
//     so no script-hash parameter is ever self-referential. Pool actions:
//     `Lend` (open: pool loses exactly the principal, escrow created, note
//     minted) and `Settle` (close: pool gains exactly the debt, note
//     burned). Escrow actions: `Repay` (borrower-signed) and `Liquidate`
//     (after the deadline). Both escrow paths return collateral to the
//     datum's borrower payment credential.
//   * `loan_note` — one-shot minting policy per loan. Minting requires
//     spending the parameterised seed UTxO, a live protocol, and a sound
//     escrow output at the desk address in the same transaction; burning
//     is always allowed (exactly -1).

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/// Inline datum of every loan-desk UTxO. The variant selects the role:
/// `PoolDatum` UTxOs are lending-pool funds; `LoanEscrowDatum` UTxOs lock
/// one borrower's collateral.
pub type DeskDatum {
  PoolDatum
  LoanEscrowDatum {
    /// The borrower's verification-key hash (payment credential).
    borrower: ByteArray,
    /// The loan-note asset name (token name of the note NFT).
    token_name: ByteArray,
    /// Amount borrowed from the pool, in lovelace.
    principal: Int,
    /// Collateral locked in the escrow, in lovelace.
    collateral: Int,
    /// POSIX ms at open. Interest steps and the deadline derive from it.
    opened_at: Int,
  }
}

/// Redeemer for the loan-desk spend (pool and escrow branches).
pub type DeskAction {
  /// Escrow branch: borrower repays; pool settles in the same tx.
  Repay
  /// Escrow branch: deadline passed; anyone holding the note settles.
  Liquidate
  /// Pool branch: settle a close — note burned, pool gains the debt.
  Settle { note_policy: PolicyId, note_name: ByteArray }
  /// Pool branch: open a loan — note minted, escrow created, pool pays
  /// out exactly the principal.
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

/// Steps elapsed since `opened_at` at the transaction's validity lower
/// bound, capped at `term_steps`. Returns 0 without a finite lower bound
/// (builders always set one; the deadline check guards liquidation).
fn steps_elapsed(
  tx: Transaction,
  opened_at: Int,
  interval: Int,
  term_steps: Int,
) -> Int {
  let Transaction { validity_range, .. } = tx
  when validity_range.lower_bound.bound_type is {
    Finite(lower) ->
      if lower <= opened_at { 0 } else {
        let steps = (lower - opened_at) / interval
        if steps > term_steps { term_steps } else { steps }
      }
    _ -> 0
  }
}

/// The datum of a desk UTxO, or None if it carries no inline datum (or a
/// datum that is not a `DeskDatum`). Builders only ever attach DeskDatums
/// at the desk address.
fn desk_datum_of(output: Output) -> Option<DeskDatum> {
  when output.datum is {
    InlineDatum(data) -> {
      // Aiken `expect` on an empty-field constructor (PoolDatum) tails the
      // unchecked field list inside the cast, which traps on-chain when
      // this runs over foreign outputs (e.g. the borrower's own collateral
      // return). Mirror the constructor index by hand instead: ctor 0 is
      // PoolDatum, ctor 1 is LoanEscrowDatum with five known fields.
      let constr = un_constr_data(data)
      let constr_index = constr.1st
      let fields = constr.2nd
      when constr_index is {
        0 -> Some(PoolDatum)
        1 -> {
          expect [borrower, token_name, principal, collateral, opened_at] =
            fields
          expect borrower: ByteArray = borrower
          expect token_name: ByteArray = token_name
          expect principal: Int = principal
          expect collateral: Int = collateral
          expect opened_at: Int = opened_at
          Some(
            LoanEscrowDatum {
              borrower,
              token_name,
              principal,
              collateral,
              opened_at,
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

/// Lovelace held in `items` at script `hash` carrying a `PoolDatum`.
fn pool_lovelace(outputs: List<Output>, hash: ByteArray) -> Int {
  list.foldr(
    outputs,
    0,
    fn(out, acc) {
      let at_desk =
        when out.address.payment_credential is {
          Script(h) -> h == hash
          _ -> False
        }
      let pooled =
        when desk_datum_of(out) is {
          Some(datum) -> is_pool_datum(datum)
          None -> False
        }
      if at_desk && pooled { acc + lovelace_of(out.value) } else { acc }
    },
  )
}

/// Net pool movement: pool-datum outputs minus pool-datum inputs, both
/// restricted to the desk address `hash`. Escrow UTxOs share the address
/// but are excluded by their datum.
fn pool_delta(tx: Transaction, hash: ByteArray) -> Int {
  let Transaction { inputs, outputs, .. } = tx
  let spent = pool_lovelace(list.map(inputs, fn(i) { i.output }), hash)
  pool_lovelace(outputs, hash) - spent
}

/// The escrow datum carried by an input/output at script `hash`, if any.
/// Callers guarantee at most one escrow participates per transaction.
fn escrow_datum_in(
  outputs: List<Output>,
  hash: ByteArray,
) -> Option<DeskDatum> {
  let candidates =
    list.filter_map(
      outputs,
      fn(out) {
        let at_desk =
          when out.address.payment_credential is {
            Script(h) -> h == hash
            _ -> False
          }
        if at_desk {
          when desk_datum_of(out) is {
            Some(datum) ->
              when datum is {
                LoanEscrowDatum { .. } -> Some(datum)
                _ -> None
              }
            None -> None
          }
        } else {
          None
        }
      },
    )
  when candidates is {
    [datum, ..] -> Some(datum)
    _ -> None
  }
}

/// The spend validator's own input — the UTxO it is locking.
fn own_input(tx: Transaction, own_ref: OutputReference) -> Input {
  expect Some(input) =
    list.find(tx.inputs, fn(i) { i.output_reference == own_ref })
  input
}

/// True iff some output pays at least `amount` lovelace to the borrower's
/// payment credential (stake credential unconstrained: enterprise and
/// base addresses both count).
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

/// True iff the mint field burns exactly -1 of `token_name` as the single
/// asset under its policy. The policy id is pinned by the pool branch's
/// redeemer in the same transaction; here we require the burn shape.
fn note_burned(tx: Transaction, token_name: ByteArray) -> Bool {
  let pairs = tx.mint |> to_pairs()
  list.any(
    pairs,
    fn(pair) {
      let Pair(policy, tokens) = pair
      quantity_of(tx.mint, policy, token_name) == -1 && dict.size(tokens) == 1
    },
  )
}

/// The LTV bound and positivity shared by lend/mint validation.
fn loan_sound(
  principal: Int,
  collateral: Int,
  settings: protocol_settings.ProtocolSettings,
) -> Bool {
  principal > 0 && collateral > 0 &&
    principal * 10_000 <= collateral * settings.max_ltv_bps
}

// ---------------------------------------------------------------------------
// loan_note — one-shot minting policy
// ---------------------------------------------------------------------------

/// Parameterised by the note's token name, the seed UTxO that must be
/// spent to mint, the loan-desk script hash, and the Settings identity.
/// `Mint` additionally requires a sound escrow output at the desk address
/// in the same transaction (the pool's `Lend` branch checks the same
/// output from the other side). `Burn` requires exactly -1.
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
        expect Some(datum) = escrow_datum_in(tx.outputs, desk_hash)
        when datum is {
          LoanEscrowDatum {
            token_name: datum_token,
            principal,
            collateral,
            ..
          } ->
            amount == 1 && asset_name == token_name &&
              !settings.pause_protocol &&
              datum_token == token_name &&
              loan_sound(principal, collateral, settings)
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

/// Parameters: the coupon interval in POSIX ms (interest/deadline math)
/// and the Settings identity. The desk address is derived off-chain from
/// these; branches identify each other through their own input address.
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
            expect Some(escrow) = escrow_datum_in(tx.outputs, desk_hash)
            when escrow is {
              LoanEscrowDatum {
                token_name: datum_token,
                principal,
                collateral,
                ..
              } -> {
                expect Some(escrow_value) =
                  list.find(
                    tx.outputs,
                    fn(o) {
                      when desk_datum_of(o) is {
                        Some(LoanEscrowDatum { .. }) -> True
                        _ -> False
                      }
                    },
                  )
                !settings.pause_protocol &&
                  quantity_of(tx.mint, note_policy, note_name) == 1 &&
                  note_name == datum_token &&
                  loan_sound(principal, collateral, settings) &&
                  lovelace_of(escrow_value.value) == collateral &&
                  pool_delta(tx, desk_hash) == -principal
              }
              _ -> False
            }
          }
          Settle { note_policy, note_name } -> {
            let Transaction { inputs, .. } = tx
            expect Some(escrow) =
              escrow_datum_in(list.map(inputs, fn(i) { i.output }), desk_hash)
            when escrow is {
              LoanEscrowDatum {
                token_name: datum_token,
                principal,
                opened_at,
                ..
              } ->
                !settings.pause_protocol &&
                  quantity_of(tx.mint, note_policy, note_name) == -1 &&
                  note_name == datum_token &&
                  pool_delta(tx, desk_hash) ==
                    protocol_settings.debt_of(
                      principal,
                      steps_elapsed(
                        tx,
                        opened_at,
                        interval,
                        settings.loan_term_steps,
                      ),
                      settings,
                    )
              _ -> False
            }
          }
          _ -> False
        }
      LoanEscrowDatum {
        borrower,
        token_name,
        principal,
        collateral,
        opened_at,
      } -> {
        let debt = protocol_settings.debt_of(
          principal,
          steps_elapsed(tx, opened_at, interval, settings.loan_term_steps),
          settings,
        )
        let settled =
          lovelace_of(own.output.value) == collateral &&
            pool_delta(tx, desk_hash) == debt &&
            pays_borrower(tx, borrower, collateral) &&
            note_burned(tx, token_name)
        when redeemer is {
          Repay -> !settings.pause_protocol && signed_by(tx, borrower) && settled
          Liquidate -> {
            let deadline = opened_at + settings.loan_term_steps * interval
            settled && is_entirely_after(tx.validity_range, deadline)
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
    principal: 1_000_000,
    collateral: 2_000_000,
    opened_at: 1_000_000,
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

fn borrower_output() -> Output {
  Output {
    address: manual_borrower_address(),
    value: from_lovelace(2_000_000),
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

/// A close transaction: escrow + pool spent, pool continuation and the
/// collateral release created, note burned, validity from `lower`.
fn settles_tx(pool_in: Int, pool_out: Int, lower: Int) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      desk_input(0, loan_datum(), 2_000_000),
      desk_input(1, PoolDatum, pool_in),
    ],
    outputs: [desk_output(PoolDatum, pool_out), borrower_output()],
    mint: from_asset(test_policy_id, test_token_name, -1),
    validity_range: after(lower),
    extra_signatories: [test_borrower],
  }
}

/// An open transaction: seed spent, pool lent against, escrow + pool
/// continuation created, note minted.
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
    validity_range: after(1_000_000),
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
// At lower = opened_at + 2*interval (2 steps elapsed): interest = 2% of
// 1_000_000 = 20_000; debt = 1_020_000.
test success_repay_settles_pool_and_escrow() {
  let lower = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_020_000, lower) |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

test fail_repay_underpays_debt() fail {
  let lower = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_000_000, lower) |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

test fail_repay_when_paused() fail {
  let lower = 1_000_000 + 2 * interval_ms
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_020_000, lower)
      |> with_settings(paused_settings())
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

// Deadline = opened_at + 4 * 60_000 = 1_240_000. A lower bound of
// 1_300_000 is entirely after it; interest caps at term (4%) → debt
// 1_040_000.
test success_liquidate_after_deadline() {
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_040_000, 1_300_000)
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Liquidate)
}

test fail_liquidate_before_deadline() fail {
  let tx =
    settles_tx(5_000_000, 5_000_000 + 1_020_000, 1_000_000 + 2 * interval_ms)
      |> with_settings(live())
  run_pool_settle(tx) && run_escrow(tx, Liquidate)
}

test fail_settle_without_settings_reference() fail {
  let lower = 1_000_000 + 2 * interval_ms
  let tx = settles_tx(5_000_000, 5_000_000 + 1_020_000, lower)
  run_pool_settle(tx) && run_escrow(tx, Repay)
}

// ---------------------------------------------------------------------------
// Data-cast probes (devnet debugging): these exercise the RAW-Data paths the
// typed fixtures above bypass — the datum the spend validator receives from
// the chain, and the settings reference input's inline datum — exactly as
// they arrive on-chain. Aiken's `expect` casts on empty-field constructors
// tail the unchecked field list; on an empty list that traps (TailList).
// ---------------------------------------------------------------------------

/// The settings reference input's `current` field as raw Data, exactly as
/// `get_settings_datum` hands it to `protocol_settings.read`.
fn settings_current_data(settings: protocol_settings.ProtocolSettings) -> Data {
  let input = mock_settings_input(settings)
  expect InlineDatum(datum_data) = input.output.datum
  expect settings_datum: SettingsDatum = datum_data
  settings_datum.current
}

/// PoolDatum (ctor 0, no fields) as raw Data must cast to DeskDatum.
test probe_cast_pool_datum() {
  let pool_data: Data = PoolDatum
  expect datum: DeskDatum = pool_data
  datum == PoolDatum
}

/// LoanEscrowDatum as raw Data must cast to DeskDatum.
test probe_cast_escrow_datum() {
  let datum_data: Data = loan_datum()
  expect datum: DeskDatum = datum_data
  datum == loan_datum()
}

/// The enveloped settings value must cast to the envelope type and unwrap.
test probe_cast_settings_envelope() {
  let current = settings_current_data(live())
  expect envelope: protocol_settings.ProtocolSettingsEnvelope = current
  envelope.settings == live()
}

/// The full settings datum must cast from Data.
test probe_cast_settings_datum() {
  let input = mock_settings_input(live())
  expect InlineDatum(datum_data) = input.output.datum
  expect _: SettingsDatum = datum_data
  True
}

/// Settings read through the raw input must return the live settings.
test probe_settings_read() {
  let tx =
    Transaction { ..placeholder, reference_inputs: [mock_settings_input(live())] }
  protocol_settings.read(tx, test_settings_policy, test_settings_token_name) ==
    live()
}

/// desk_datum_of over a foreign (change) output must not trap: Mesh's
/// TxBuilder appends a payer change output with no datum, which the pool
/// branch scans via pool_delta. (NoDatum short-circuits before decode.)
test probe_desk_datum_of_foreign_output() {
  let foreign = mock_input(mock_output_reference(2)).output
  desk_datum_of(foreign) == None
}

/// desk_datum_of must decode pool/escrow datums from raw Data.
test probe_desk_datum_of_decodes() {
  let pool_out = desk_output(PoolDatum, 5_000_000)
  let escrow_out = desk_output(loan_datum(), 2_000_000)
  desk_datum_of(pool_out) == Some(PoolDatum) &&
    desk_datum_of(escrow_out) == Some(loan_datum())
}
