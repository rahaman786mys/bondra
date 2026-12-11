import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useDialog } from "../lib/dialog.js";

export type TxStage = "building" | "submitted" | "success" | "error";

/** The one shared modal: a docket sheet with a wax-stamp state. */
export function TxModal({
  title,
  state,
  hash,
  error,
  note,
  statusText,
  onClose,
  explorerBase,
  primary,
}: {
  title: string;
  state: TxStage;
  hash?: string;
  error?: string;
  note?: string;
  statusText?: string;
  onClose: () => void;
  explorerBase?: string;
  primary?: { label: string; onClick: () => void };
}) {
  const done = state !== "building";
  const modalRef = useDialog(onClose, done);
  useLayoutEffect(() => {
    // The busy dialog holds focus on its container; when controls appear,
    // move focus to the primary action (or a dismiss action if there is none).
    if (!done) return;
    const el = modalRef.current;
    if (!el) return;
    const active = document.activeElement;
    if (active && active !== el && el.contains(active) && !active.matches("a")) return;
    const target =
      el.querySelector<HTMLElement>("[data-primary]") ??
      el.querySelector<HTMLElement>("[data-dismiss]");
    target?.focus();
  }, [done, modalRef]);
  const stampText = state === "success" ? "entered" : state === "error" ? "refused" : state === "submitted" ? "filed" : "pressing";
  const stampColor = state === "error" ? "var(--verm)" : state === "success" ? "var(--green)" : "var(--faint)";

  return createPortal(
    <AnimatePresence>
      <motion.div
        className="overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={done ? onClose : undefined}
      >
        <motion.div
          ref={modalRef}
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-modal-title"
          initial={{ opacity: 0, y: 22, rotate: 0.4 }}
          animate={{ opacity: 1, y: 0, rotate: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-stamp" style={{ color: stampColor }}>
            <span>{stampText}</span>
          </div>
          <h3 id="tx-modal-title">{title}</h3>
          <div aria-busy={state === "building"} />
          <div className="row" style={{ margin: "10px 0 16px", gap: 10 }}>
            {state === "success" ? (
              <span className="chip green" role="status">{statusText ?? "Recorded in Simulation"}</span>
            ) : state === "submitted" ? (
              <span className="chip plain" role="status">{statusText ?? "Submitted · awaiting inclusion"}</span>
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
              <button className="btn" data-dismiss onClick={onClose}>Close</button>
              {state === "success" && primary ? (
                <button className="btn primary" data-primary onClick={primary.onClick}>{primary.label}</button>
              ) : null}
            </div>
          ) : null}
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
