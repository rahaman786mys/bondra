import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { availableWallets, type DeploymentFile } from "../lib/chain.js";
import { PreprodBoard } from "./PreprodBoard.js";
import { Receipts } from "./Receipts.js";

/**
 * The selected Preprod state before a usable desk snapshot exists. Each state
 * is explicit: checking configuration, no deployment, no wallet, connecting,
 * failed connection, failed first read. It never falls back to Simulation data.
 */
export function PreprodGate({
  checked,
  deployment,
  connecting,
  error,
  connected,
  hasSnapshot,
  onConnect,
  onRetry,
  onSwitchSimulation,
}: {
  checked: boolean;
  deployment: DeploymentFile | null;
  connecting: boolean;
  error: string | null;
  connected: boolean;
  hasSnapshot: boolean;
  onConnect: (name: string) => void;
  onRetry: () => void;
  onSwitchSimulation: () => void;
}) {
  const [board, setBoard] = useState(false);
  const [receipts, setReceipts] = useState(false);
  const wallets = availableWallets();

  let body: ReactNode;
  if (!checked) {
    body = (
      <div className="row" style={{ gap: 10 }}>
        <div className="spinner" />
        <span>Checking Preprod configuration…</span>
      </div>
    );
  } else if (!deployment) {
    body = (
      <>
        <p className="lede" style={{ marginTop: 0 }}>
          Preprod is not configured here. Run <span className="mono">just frontend</span> locally to
          open the Preprod board.
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <button className="btn primary" onClick={() => setReceipts(true)}>
            View Preprod receipts
          </button>
        </div>
      </>
    );
  } else if (!connected) {
    body = (
      <>
        <p className="lede" style={{ marginTop: 0 }}>
          {connecting
            ? "Connecting wallet…"
            : error
              ? "Could not connect the wallet."
              : "Open the Preprod board for wallet-free reads. Connect a Preprod wallet to use the loan desk."}
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          <button className="btn" onClick={() => setBoard(true)}>
            Preprod board
          </button>
          {!connecting
            ? wallets.map((w) => (
                <button key={w.id} className="btn primary" onClick={() => onConnect(w.id)}>
                  Connect wallet · {w.name}
                </button>
              ))
            : null}
          {!connecting && wallets.length === 0 ? (
            <span className="dim small">No CIP-30 wallet in this browser. Install Lace, Eternl or Nami.</span>
          ) : null}
        </div>
        {error ? <div className="note warn" style={{ marginTop: 12 }}>{error}</div> : null}
      </>
    );
  } else if (!hasSnapshot) {
    body = (
      <>
        <p className="lede" style={{ marginTop: 0 }}>
          {error ? "Could not read Preprod desk." : "Reading Preprod desk…"}
        </p>
        <div className="row wrap" style={{ marginTop: 14 }}>
          {error ? (
            <button className="btn primary" onClick={onRetry}>
              Retry Preprod
            </button>
          ) : (
            <div className="row" style={{ gap: 10 }}>
              <div className="spinner" />
              <span className="dim small">no Simulation defaults are shown while reading</span>
            </div>
          )}
        </div>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => setBoard(true)}>
            Preprod board
          </button>
          <button className="btn ghost" onClick={() => setReceipts(true)}>
            View Preprod receipts
          </button>
        </div>
        {error ? <div className="note warn" style={{ marginTop: 12 }}>{error}</div> : null}
      </>
    );
  } else {
    body = null;
  }

  return (
    <motion.div
      className="sheet"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      style={{ maxWidth: 720, margin: "30px auto" }}
    >
      <div className="sheet-head">
        <h2 className="sheet-title">Preprod</h2>
        <span className="mini-label">Cardano Preprod · loan desk</span>
      </div>
      {body}
      <div className="row wrap" style={{ marginTop: 18, paddingTop: 12, borderTop: "1px solid var(--rule)" }}>
        <button className="btn ghost" onClick={onSwitchSimulation}>
          Switch to Simulation
        </button>
      </div>
      {board && deployment ? <PreprodBoard deployment={deployment} onClose={() => setBoard(false)} /> : null}
      {receipts ? <Receipts onClose={() => setReceipts(false)} /> : null}
    </motion.div>
  );
}

/** The bond tabs in Preprod: the CIP-113 core is not deployed here. */
export function PreprodBondNotice({ onSwitchSimulation }: { onSwitchSimulation: () => void }) {
  return (
    <div className="sheet" style={{ maxWidth: 720, margin: "30px auto" }}>
      <div className="sheet-head">
        <h2 className="sheet-title">Certificates</h2>
        <span className="mini-label">Simulation only in this release</span>
      </div>
      <p className="lede" style={{ marginTop: 0 }}>
        Certificate issuance, coupons and transfers are available in Simulation. The CIP-113 bond
        core is not deployed on Preprod in this release.
      </p>
      <button className="btn primary" style={{ marginTop: 8 }} onClick={onSwitchSimulation}>
        Switch to Simulation
      </button>
    </div>
  );
}
