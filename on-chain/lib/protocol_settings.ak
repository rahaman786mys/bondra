use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction}
use contracts_library/settings/utils.{get_settings_datum}

// Bondra's protocol settings, stored in the `current` field of a
// contracts-library Settings datum (see ../spec/bondra.md). The Settings
// validator itself ships precompiled in `@contracts-library/meshjs` and is
// deployed from the off-chain component:
//
//   just -f off-chain/Justfile settings-init   # launch (unpaused, default rates)
//   just -f off-chain/Justfile pause           # propose+apply pause_protocol = true
//   just -f off-chain/Justfile unpause
//   just -f off-chain/Justfile set-rates <interest_bps_per_step> <max_ltv_bps> <loan_term_steps>
//
// The record is stored ENVELOPED — `current` is
// Constr(0, [Constr(0, [Bool, Int, Int, Int])]) — because the library's
// `settings_typed` validator only admits values of exactly Constr(0, [_])
// (one field). The outer constructor is the admissibility envelope; the
// inner record is Bondra's settings.

/// The protocol-wide settings Bondra's validators read on every spend.
pub type ProtocolSettings {
  pause_protocol: Bool,
  /// Interest charged per coupon step, in basis points of principal
  /// (10000 = 100%). Applied linearly: `principal * bps * steps / 10_000`.
  interest_bps_per_step: Int,
  /// Maximum loan-to-value at open, in basis points of collateral
  /// (10000 = 100%). Open requires `principal * 10_000 <= collateral * max_ltv_bps`.
  max_ltv_bps: Int,
  /// Loan term in coupon steps; the escrow deadline is
  /// `opened_at + loan_term_steps * interval`.
  loan_term_steps: Int,
}

/// The typed-settings admissibility envelope: Constr(0, [record]).
pub type ProtocolSettingsEnvelope {
  settings: ProtocolSettings
}

/// Read the settings from the reference input holding the Settings NFT.
/// Fails if that reference input is missing or malformed. `settings_policy`
/// and `settings_token_name` must come from validator parameters, never
/// from a datum or redeemer.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> ProtocolSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect envelope: ProtocolSettingsEnvelope = datum.current
  envelope.settings
}

/// Interest on `principal` after `steps` coupon steps at a *snapshot* rate.
/// Integer division truncates toward zero; callers pass non-negative values.
pub fn interest_with(principal: Int, rate_bps: Int, steps: Int) -> Int {
  principal * rate_bps * steps / 10_000
}

/// Total debt at a snapshot rate: principal + linear interest.
pub fn debt_with(principal: Int, rate_bps: Int, steps: Int) -> Int {
  principal + interest_with(principal, rate_bps, steps)
}

/// Interest owed on `principal` after `steps` coupon steps at the Settings
/// rate. Kept for tooling that quotes from live settings (the validators use
/// the rate snapshot in the escrow datum instead).
pub fn interest_owed(principal: Int, steps: Int, settings: ProtocolSettings) -> Int {
  interest_with(principal, settings.interest_bps_per_step, steps)
}

/// Total debt (principal + interest) at the Settings rate.
pub fn debt_of(principal: Int, steps: Int, settings: ProtocolSettings) -> Int {
  debt_with(principal, settings.interest_bps_per_step, steps)
}
