import { motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useDialog } from "../lib/dialog.js";

/**
 * The two real preprod transactions behind the loan desk. Static on purpose:
 * it must render on the hosted build, where no deployment.json exists, and
 * stay honest about what is simulation and what is chain data.
 */
const OPEN_TX = "3ad9c209966597b34185eeb2441b1a3ab256539e64e12c5a3fbd8ebdbd69a624";
const REPAY_TX = "05c93b5f1a7fab0f232299855d1a927dd69670864425371c7bc57b11d9fceaee";
const SETTINGS_POLICY = "251f270b9f3759a8e978ad215523c96488cda03ca93e90f7d3994afb";
const DESK_ADDRESS = "addr_test1wzpa4p59qf8dz7jq7r3m0g8mjzv5d40u87hdmwvss2mg8ccjez950";

const tx = (hash: string) => `https://preprod.cardanoscan.io/transaction/${hash}`;

export function Receipts({ onClose }: { onClose: () => void }) {
  const modalRef = useDialog(onClose);
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <motion.div
        ref={modalRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipts-title"
        style={{ width: "min(660px, 94vw)" }}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="receipts-title">Preprod receipts</h3>
        <div className="dim small" style={{ marginBottom: 14 }}>
          <b>Loan desk · Cardano preprod.</b> Real transactions, not a simulation. The certificate
          walkthrough in this app is a <b>Simulation</b>.
        </div>

        <div className="sheet thin" style={{ marginBottom: 12 }}>
          <div className="mini-label">Open loan · 150 ADA collateral / 50 ADA borrowed</div>
          <a className="hash cobalt small" href={tx(OPEN_TX)} target="_blank" rel="noreferrer">
            {OPEN_TX} ↗
          </a>
        </div>
        <div className="sheet thin" style={{ marginBottom: 12 }}>
          <div className="mini-label">Repay · 50 ADA principal · zero interest</div>
          <a className="hash cobalt small" href={tx(REPAY_TX)} target="_blank" rel="noreferrer">
            {REPAY_TX} ↗
          </a>
        </div>

        <table className="ledger" style={{ marginBottom: 10 }}>
          <tbody>
            <tr><td className="dim">Network</td><td className="num">preprod</td></tr>
            <tr><td className="dim">Settings policy</td><td className="num" style={{ fontSize: 10 }}>{SETTINGS_POLICY}</td></tr>
            <tr><td className="dim">Loan desk</td><td className="num" style={{ fontSize: 10 }}>{DESK_ADDRESS}</td></tr>
            <tr><td className="dim">Certificate walkthrough</td><td className="num">simulation</td></tr>
          </tbody>
        </table>

        <div className="note">
          The desk opened and repaid a real loan from split pool liquidity. The certificate demo
          moves simulated ADA; it never touches these funds.
        </div>

        <div style={{ marginTop: 18, textAlign: "right" }}>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
