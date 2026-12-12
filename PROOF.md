# Proof

What is real in this repository, what is a simulation, and how to check both.

## Live Preprod run — 12 December 2026

A fresh test wallet opened and repaid a loan against the deployed desk on Cardano Preprod.

| Step | Transaction | Result |
|---|---|---|
| Open | [`a2c314f86c3c2b9359b94e7ab375f06a97597220464bdcc66e3bd4a2ab4e8393`](https://preprod.cardanoscan.io/transaction/a2c314f86c3c2b9359b94e7ab375f06a97597220464bdcc66e3bd4a2ab4e8393) | Locked 50 ADA collateral, borrowed 20 ADA from the pool, minted one loan note |
| Repay | [`16daeffc3e557f5739508a530b57474eeab3e58458e1eb07ee2aa659314c8054`](https://preprod.cardanoscan.io/transaction/16daeffc3e557f5739508a530b57474eeab3e58458e1eb07ee2aa659314c8054) | Paid 20.80 ADA (20 principal + 0.80 interest, 1%/step × 4 steps), returned 50 ADA collateral, burned the note |

- Desk: `addr_test1wzpa4p59qf8dz7jq7r3m0g8mjzv5d40u87hdmwvss2mg8ccjez950`
- Settings seed: `3dbed43875c47200805bb23a0a2161bdcf4d57955c75a6f6772470090a77e8d1#0`
- Live note policy: `be703b6b50bb0544aed765b2c0ec1c67109aae5f605eee4e78067156`
- Open slot `141413674` (fee 0.510578 ADA), repay slot `141413784` (fee 0.519621 ADA)
- Pool after repay: **60.80 ADA**; escrow consumed

## Historical Preprod receipts

| Step | Transaction | Result |
|---|---|---|
| Open | [`3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624`](https://preprod.cardanoscan.io/transaction/3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624) | Locked 150 ADA collateral, borrowed 50 ADA, minted one loan note |
| Repay | [`05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee`](https://preprod.cardanoscan.io/transaction/05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee) | Repaid 50 ADA at zero interest, returned 150 ADA collateral, burned the note |

Both pairs are also linked inside the app under **View Preprod receipts**.

## Reproduce the live run

The CLI reads a signing wallet from `MNEMONIC` and a provider from `KOIOS_URL`.
`CARDANO_NETWORK` must be exported in the shell: the root `.env` sets `preview`,
and `loadEnv` does not override an existing process variable.

```bash
export CARDANO_NETWORK=preprod
export KOIOS_URL=https://preprod.koios.rest/api/v1
export MNEMONIC="..."            # your own funded test wallet, never committed
npx tsx src/cli.ts status
npx tsx src/cli.ts open-loan demo 50 20
npx tsx src/cli.ts repay demo
```

`open-loan` and `repay` are built by `off-chain/src/loan.ts` (`LoanDesk.openLoan`,
`repayLoan`) and signed locally. The live transactions above were submitted
through Koios with the same builders; the note script was derived from the
open-time seed output.

## What is a simulation

The **Bondra certificate walkthrough** — issue, claim, transfer, maturity — is a
simulation in the browser. It moves no funds and settles no sale. The film at
`ui/public/story/` is a rendering of that walkthrough.

## What the validators enforce (and what they do not)

Enforced and covered by Aiken tests in `on-chain/validators/bondra.ak`:

- note mint and burn tied to the desk's policy and action
- LTV and debt-at-maturity bounds at open
- pool delta equals principal at open, principal + interest at close
- repay requires the borrower's signature; liquidation is time-gated
- pause blocks new risk; repayment and settlement still settle

Not proven by the current tests: canonical note provenance across an arbitrary
mint, escrow origination, one-to-one exit pairing, and the width/endpoints of
the time range. These are documented limits, not claims.

ContractsLibrary is beta and unaudited.
