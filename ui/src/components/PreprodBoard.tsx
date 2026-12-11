import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { createPortal } from "react-dom";
import {
  makeNetwork,
  makeProvider,
  readOnlyPreprod,
  type DeploymentFile,
  type ReadOnlyState,
} from "../lib/chain.js";
import {
  LoanDeskContract,
  settingsRefFor,
} from "bondra-off-chain";
import { ada, explorerBaseFor, pct, shortHash } from "../lib/format.js";
import { useDialog } from "../lib/dialog.js";

export function PreprodBoard({ deployment, onClose }: { deployment: DeploymentFile; onClose: () => void }) {
  const modalRef = useDialog(onClose);
  const [data, setData] = useState<ReadOnlyState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [desk, setDesk] = useState<{ address: string; hash: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const connection = makeProvider(deployment);
        const { provider } = connection;
        const network = await makeNetwork(deployment, provider);
        const networkId = deployment.network === "mainnet" ? 1 : 0;
        const settings = settingsRefFor(deployment.settings, networkId);
        const contract = new LoanDeskContract({
          provider,
          network,
          settings,
          interval: deployment.interval,
        });
        const scripts = contract.getDeskScripts();
        const state = await readOnlyPreprod(connection, settings, scripts.deskAddress);
        if (cancelled) return;
        setDesk({ address: scripts.deskAddress, hash: scripts.deskHash });
        setData(state);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deployment]);

  const explorer = explorerBaseFor(deployment.network);

  return createPortal(
    <div className="overlay" onClick={onClose}>
      <motion.div
        ref={modalRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preprod-board-title"
        style={{ width: "min(680px, 94vw)" }}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="preprod-board-title">Preprod board</h3>
        <div className="dim small" style={{ marginBottom: 14 }}>
          Wallet-free chain data for the configured loan desk.
        </div>

        {error ? <div className="note warn">{error}</div> : null}
        {!data && !error ? <div className="row"><div className="spinner" /><span className="dim small">reading preprod…</span></div> : null}

        {data ? (
          <>
            <div className="grid cols-2" style={{ gap: 10, marginBottom: 14 }}>
              <div className="sheet thin">
                <div className="mini-label">Pool available</div>
                <div className="num" style={{ fontSize: 20 }}>{ada(data.pool)} ADA</div>
              </div>
              <div className="sheet thin">
                <div className="mini-label">Open escrows</div>
                <div className="num" style={{ fontSize: 20 }}>{data.escrows.length}</div>
              </div>
            </div>

            <table className="ledger" style={{ marginBottom: 12 }}>
              <tbody>
                <tr><td className="dim">paused</td><td className="num">{String(data.state.paused)}</td></tr>
                <tr><td className="dim">interest per step</td><td className="num">{pct(data.state.interestBpsPerStep)}</td></tr>
                <tr><td className="dim">max LTV</td><td className="num">{pct(data.state.maxLtvBps, 0)}</td></tr>
                <tr><td className="dim">loan term</td><td className="num">{data.state.loanTermSteps} steps</td></tr>
                {data.state.pending ? (
                  <tr><td className="dim">pending change</td><td className="num">applies after {new Date(data.state.pending.applyAfter).toISOString()}</td></tr>
                ) : null}
              </tbody>
            </table>

            <div className="mini-label" style={{ marginBottom: 4 }}>Settings UTxO</div>
            {explorer ? (
              <a className="hash cobalt" href={`${explorer}${data.settingsUtxo.txHash}`} target="_blank" rel="noreferrer">
                {data.settingsUtxo.txHash}#{data.settingsUtxo.outputIndex} ↗
              </a>
            ) : <div className="hash">{data.settingsUtxo.txHash}#{data.settingsUtxo.outputIndex}</div>}
            <div style={{ height: 10 }} />
            <div className="mini-label" style={{ marginBottom: 4 }}>Loan desk</div>
            <div className="hash">{desk?.address}</div>
            <div className="hash faint">hash {shortHash(desk?.hash ?? "", 16, 8)}</div>

            {data.escrows.length > 0 ? (
              <div style={{ marginTop: 12 }}>
                <div className="mini-label" style={{ marginBottom: 4 }}>Open loans</div>
                {data.escrows.map((e: ReadOnlyState["escrows"][number]) => (
                  <div className="spread" key={`${e.ref.txHash}#${e.ref.outputIndex}`} style={{ borderTop: "1px solid var(--rule-soft)", padding: "7px 0" }}>
                    <span className="num small">{ada(e.datum.principal)} ADA · {ada(e.datum.collateral)} coll · {pct(e.datum.rateBps)}/step</span>
                    {explorer ? (
                      <a className="hash cobalt small" href={`${explorer}${e.ref.txHash}`} target="_blank" rel="noreferrer">
                        {shortHash(e.ref.txHash, 8, 6)} ↗
                      </a>
                    ) : <span className="hash small">{shortHash(e.ref.txHash, 8, 6)}</span>}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        <div style={{ marginTop: 18, textAlign: "right" }}>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
