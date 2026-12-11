import { motion } from "framer-motion";
import { createPortal } from "react-dom";
import { useDialog } from "../lib/dialog.js";
import { useStill } from "./Ink.js";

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
  const still = useStill();
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <motion.div
        ref={modalRef}
        className="modal receipts-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipts-title"
        aria-describedby="receipts-summary"
        initial={still ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="receipts-title">Preprod receipts</h3>
        <p id="receipts-summary" className="receipts-intro">
          Historical loan desk transactions on Cardano Preprod. The certificate walkthrough in this app is a <b>Simulation</b>.
        </p>

        <div className="receipt-pair">
          <article className="sheet thin flat receipt">
            <h4 className="sheet-title">Open loan</h4>
            <p className="receipt-amount">50 ADA <span>borrowed</span></p>
            <p className="dim small">150 ADA collateral locked.</p>
            <a className="receipt-link" href={tx(OPEN_TX)} target="_blank" rel="noreferrer">
              View open transaction <span aria-hidden="true">↗</span>
            </a>
            <span className="hash">{OPEN_TX}</span>
          </article>
          <article className="sheet thin flat receipt">
            <h4 className="sheet-title">Repay</h4>
            <p className="receipt-amount">50 ADA <span>principal repaid</span></p>
            <p className="dim small">Zero interest. All 150 ADA collateral returned.</p>
            <a className="receipt-link" href={tx(REPAY_TX)} target="_blank" rel="noreferrer">
              View repay transaction <span aria-hidden="true">↗</span>
            </a>
            <span className="hash">{REPAY_TX}</span>
          </article>
        </div>

        <table className="ledger receipts-details">
          <tbody>
            <tr><th scope="row">Network</th><td className="num">Preprod</td></tr>
            <tr><th scope="row">Settings policy</th><td className="hash">{SETTINGS_POLICY}</td></tr>
            <tr><th scope="row">Loan desk</th><td className="hash">{DESK_ADDRESS}</td></tr>
            <tr><th scope="row">Certificate walkthrough</th><td className="num">Simulation</td></tr>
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
