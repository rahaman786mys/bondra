import { AnimatePresence, motion } from "framer-motion";

/** The one shared modal: a docket sheet with a wax-stamp state. */
export function TxModal({
  title,
  state,
  hash,
  error,
  note,
  onClose,
  explorerBase,
  primary,
}: {
  title: string;
  state: "building" | "success" | "error";
  hash?: string;
  error?: string;
  note?: string;
  onClose: () => void;
  explorerBase?: string;
  primary?: { label: string; onClick: () => void };
}) {
  const done = state === "success" || state === "error";
  const stampText = state === "success" ? "entered" : state === "error" ? "refused" : "pressing";
  const stampColor = state === "error" ? "var(--verm)" : state === "success" ? "var(--green)" : "var(--faint)";

  return (
    <AnimatePresence>
      <motion.div
        className="overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={done ? onClose : undefined}
      >
        <motion.div
          className="modal"
          initial={{ opacity: 0, y: 22, rotate: 0.4 }}
          animate={{ opacity: 1, y: 0, rotate: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-stamp" style={{ color: stampColor }}>
            <span>{stampText}</span>
          </div>
          <h3>{title}</h3>
          <div className="row" style={{ margin: "10px 0 16px", gap: 10 }}>
            {state === "success" ? (
              <span className="chip green">confirmed</span>
            ) : state === "error" ? (
              <span className="chip verm">failed</span>
            ) : (
              <>
                <div className="spinner" />
                <span className="dim small">building, signing, submitting…</span>
              </>
            )}
          </div>

          {hash ? (
            <div style={{ marginBottom: 12 }}>
              <div className="mini-label" style={{ marginBottom: 4 }}>Transaction</div>
              <div className="hash">{hash}</div>
              {explorerBase ? (
                <a className="small cobalt" href={`${explorerBase}${hash}`} target="_blank" rel="noreferrer">
                  View on explorer ↗
                </a>
              ) : null}
            </div>
          ) : null}

          {error ? <div className="note warn">{error}</div> : null}
          {state === "success" && note ? <div className="note">{note}</div> : null}

          {done ? (
            <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn" onClick={onClose}>Close</button>
              {state === "success" && primary ? (
                <button className="btn primary" onClick={primary.onClick}>{primary.label}</button>
              ) : null}
            </div>
          ) : null}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
