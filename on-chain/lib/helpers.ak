use cardano/address.{Address, Script}
use cardano/assets.{Assets, add, from_lovelace, zero}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum}
use protocol_settings.{ProtocolSettings, ProtocolSettingsEnvelope}

pub const test_token_name = "loan1"

pub const test_policy_id =
  #"00000000000000000000000000000000000000000000000000000000"

pub const test_settings_policy =
  #"11111111111111111111111111111111111111111111111111111111"

pub const test_settings_token_name = "settings"

pub const test_borrower: ByteArray =
  #"22222222222222222222222222222222222222222222222222220000"

/// One script hash for the whole loan desk (pool + escrows share the
/// address; the datum dispatches). Replaces the former escrow/pool pair.
pub const test_desk_hash: ByteArray =
  #"33333333333333333333333333333333333333333333333333300000"

pub fn mock_output_reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: index,
  }
}

pub fn mock_input(output_reference: OutputReference) -> Input {
  Input {
    output_reference,
    output: Output {
      address: address.from_verification_key(
        #"00000000000000000000000000000000000000000000000000000000",
      ),
      value: zero,
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// Build a bare output at a script address (payment credential = the given
/// script hash) carrying `value`. Used for pool/escrow continuations in tests.
pub fn mock_script_output(
  script_hash: ByteArray,
  value: Assets,
) -> Output {
  Output {
    address: Address {
      payment_credential: Script(script_hash),
      stake_credential: None,
    },
    value,
    datum: NoDatum,
    reference_script: None,
  }
}

/// The Settings UTxO as a reference input: the settings NFT plus ADA, with
/// the given settings as `current`.
pub fn mock_settings_input(settings: ProtocolSettings) -> Input {
  let current: Data = ProtocolSettingsEnvelope { settings }
  Input {
    output_reference: mock_output_reference(9),
    output: Output {
      address: address.from_script(test_settings_policy),
      value: from_lovelace(2_000_000)
        |> add(test_settings_policy, test_settings_token_name, 1),
      datum: InlineDatum(SettingsDatum { current, next: None, next_apply: None }),
      reference_script: None,
    },
  }
}

/// A transaction carrying the Settings UTxO as a reference input.
pub fn with_settings(tx: Transaction, settings: ProtocolSettings) -> Transaction {
  Transaction { ..tx, reference_inputs: [mock_settings_input(settings)] }
}

/// Default live settings for tests: unpaused, 1% interest per step,
/// 50% max LTV, 4-step term.
pub const live_settings = ProtocolSettings {
  pause_protocol: False,
  interest_bps_per_step: 100,
  max_ltv_bps: 5000,
  loan_term_steps: 4,
}

pub fn borrower_address() -> Address {
  address.from_verification_key(#"22222222222222222222222222222222222222222222222222222000")
}
