import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { availableWallets, loadDeployment, LiveSession, type DeploymentFile, type LiveSnapshot } from "./lib/chain.js";
import { demo, useDemo } from "./lib/demo.js";
import { ada, shortAddress } from "./lib/format.js";
import Overview from "./screens/Overview.js";
import Deposit from "./screens/Deposit.js";
import Bonds from "./screens/Bonds.js";
import Loans from "./screens/Loans.js";
import Governance from "./screens/Governance.js";
import { useStill } from "./components/Ink.js";
import { Backdrop } from "./components/Backdrop.js";
import { PreprodBoard } from "./components/PreprodBoard.js";
import { Receipts } from "./components/Receipts.js";
import { PreprodBondNotice, PreprodGate } from "./components/PreprodGate.js";

export type Tab = "overview" | "deposit" | "bonds" | "loans" | "governance";

const TABS: { id: Tab; label: string; index: string }[] = [
  { id: "overview", label: "The desk", index: "I" },
  { id: "deposit", label: "Issue a bond", index: "II" },
  { id: "bonds", label: "My certificates", index: "III" },
  { id: "loans", label: "Loan docket", index: "IV" },
  { id: "governance", label: "Governance", index: "V" },
];

export type LiveCtx = {
  deployment: DeploymentFile;
  session: LiveSession;
  snapshot: LiveSnapshot | null;
  /** Reading the first snapshot or refreshing failed. */
  error: string | null;
  refresh: () => Promise<void>;
};

const today = () =>
  new Date()
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const deploymentState = useDeployment();
  const liveState = useLive(deploymentState.deployment, mode);
  const d = useDemo();
  const reduce = useStill();
  const stageRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // AnimatePresence unmounts the previous screen before mounting the next.
    // Never steal focus from an open dialog while waiting it out.
    const id = window.setTimeout(() => {
      if (document.querySelector('[role="dialog"]')) return;
      const heading = stageRef.current?.querySelector<HTMLElement>("h1");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
    }, 380);
    return () => window.clearTimeout(id);
  }, [tab]);
  const [theme, setTheme] = useState<"paper" | "night">(() => {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("bondra.theme");
      if (saved === "night" || saved === "paper") return saved;
    }
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "night"
      : "paper";
  });

  useEffect(() => {
    document.documentElement.dataset.still = reduce ? "true" : "false";
  }, [reduce]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === "night" ? "dark" : "light";
    try {
      localStorage.setItem("bondra.theme", theme);
    } catch {
      /* private mode */
    }
  }, [theme]);

  const live = liveState.ctx;
  // The selected mode drives the masthead and content even before a session
  // exists. Only a successful Preprod snapshot is passed to the screens.
  const preprodReady = mode === "live" && live !== null && live.snapshot !== null;
  const stale = preprodReady && live?.error !== null;
  const activeLive = preprodReady ? live : null;
  const paused = preprodReady ? live!.snapshot!.settings.paused : d.params.paused;

  // If a Preprod session exists but its first read was discarded by a mode
  // switch, read once as soon as Preprod is selected again.
  useEffect(() => {
    if (
      mode === "live" &&
      live !== null &&
      live.snapshot === null &&
      !liveState.connecting &&
      !liveState.error
    ) {
      void liveState.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, live?.session, live?.snapshot, liveState.connecting, liveState.error]);

  return (
    <div className="shell">
      <Backdrop />
      <header className="masthead">
        <div className="masthead-inner">
          <div className="masthead-top">
            <button className="wordmark" onClick={() => setTab("overview")} aria-label="Bondra — the desk">
              <span className="wordmark-name">
                Bondra<i>.</i>
              </span>
              <span className="wordmark-sub">
                Issuing house
                <br />
                for on-chain bonds
              </span>
            </button>

            <div className="masthead-meta">
              <button
                className="theme-btn"
                onClick={() => setTheme(theme === "night" ? "paper" : "night")}
                title={theme === "night" ? "Switch to the paper ledger" : "Switch to the night desk"}
              >
                <span className="glyph">{theme === "night" ? "☀" : "☾"}</span>
                {theme === "night" ? "day" : "night"}
              </button>
              <span className={`chip mode-chip ${mode === "live" ? "green" : "plain"}`}>
                <span className="pip" />
                {mode === "live"
                  ? preprodReady
                    ? stale
                      ? "preprod · stale"
                      : "preprod"
                    : "preprod · not connected"
                  : "Simulation"}
              </span>
              {mode === "demo" || preprodReady ? (
                <span className={`chip ${paused ? "verm" : "plain"}`}>{paused ? "paused" : "open"}</span>
              ) : null}
              <span className="rule-v" />
              <span className="num" style={{ letterSpacing: "0.12em" }}>{today()}</span>
              <span className="rule-v" />
              <WalletPanel mode={mode} setMode={setMode} deployment={deploymentState} live={liveState} demoBalance={d.balance} />
            </div>
          </div>

          <div className="spread" style={{ gap: 20 }}>
            <nav className="tabbar" aria-label="Sections">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  className="tab"
                  data-active={tab === t.id}
                  onClick={() => setTab(t.id)}
                >
                  <span className="tab-num">{t.index}</span>
                  <span>{t.label}</span>
                  {tab === t.id ? (
                    <motion.span
                      layoutId="tab-underline"
                      className="tab-underline"
                      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                    />
                  ) : null}
                </button>
              ))}
            </nav>

            {mode === "demo" ? (
              <div className="row" style={{ paddingBottom: 6 }}>
                <span className="mini-label">acting as</span>
                <div className="mode-switch">
                  <button data-on={d.persona === "you"} onClick={() => demo.setPersona("you")}>Holder</button>
                  <button data-on={d.persona === "buyer"} onClick={() => demo.setPersona("buyer")}>Buyer</button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="rail">bondra · fixed-term credit · cardano</div>

      <main className="stage" ref={stageRef}>
        {mode === "live" && !preprodReady ? (
          <PreprodGate
            checked={deploymentState.checked}
            deployment={deploymentState.deployment}
            connecting={liveState.connecting}
            error={liveState.error}
            connected={live !== null}
            hasSnapshot={live?.snapshot != null}
            onConnect={liveState.connect}
            onRetry={() => void liveState.refresh()}
            onSwitchSimulation={() => setMode("demo")}
          />
        ) : (
          <>
            {stale ? (
              <div className="note warn" style={{ marginBottom: 16 }}>
                Could not refresh Preprod. Showing the last successful read.
                <button className="btn small" style={{ marginLeft: 10 }} onClick={() => void liveState.refresh()}>
                  Retry Preprod
                </button>
              </div>
            ) : null}
            <fieldset disabled={stale} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={reduce ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -10 }}
                  transition={{ duration: 0.34, ease: [0.22, 0.7, 0.2, 1] }}
                >
                  {mode === "live" && (tab === "deposit" || tab === "bonds") ? (
                    <PreprodBondNotice onSwitchSimulation={() => setMode("demo")} />
                  ) : (
                    <>
                      {tab === "overview" && <Overview go={setTab} live={activeLive} demoState={d} />}
                      {tab === "deposit" && <Deposit live={activeLive} demoState={d} go={setTab} />}
                      {tab === "bonds" && <Bonds live={activeLive} demoState={d} go={setTab} />}
                      {tab === "loans" && <Loans live={activeLive} demoState={d} />}
                      {tab === "governance" && <Governance live={activeLive} demoState={d} />}
                    </>
                  )}
                </motion.div>
              </AnimatePresence>
            </fieldset>
          </>
        )}

        <div className="spread" style={{ marginTop: 44, paddingTop: 12, borderTop: "1px solid var(--rule)" }}>
          <span className="mini-label">Aiken validators · CIP-113 · contracts-library</span>
          <span className="mini-label">
            {mode === "demo" ? "Simulated ledger · no funds move" : "Cardano Preprod · loan desk"}
          </span>
        </div>
      </main>
    </div>
  );
}

function WalletPanel({
  mode,
  setMode,
  deployment,
  live,
  demoBalance,
}: {
  mode: "demo" | "live";
  setMode: (m: "demo" | "live") => void;
  deployment: ReturnType<typeof useDeployment>;
  live: ReturnType<typeof useLive>;
  demoBalance: number;
}) {
  const [open, setOpen] = useState(false);
  const [board, setBoard] = useState(false);
  const [receipts, setReceipts] = useState(false);
  const wallets = availableWallets();

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", rowGap: 8 }}>
      <div className="mode-switch">
        <button data-on={mode === "demo"} onClick={() => setMode("demo")}>Simulation</button>
        <button
          data-on={mode === "live"}
          onClick={() => setMode("live")}
          title={deployment.deployment ? "Preprod mode" : "Serve ui/public/deployment.json to enable Preprod"}
        >
          Preprod
        </button>
      </div>

      {mode === "demo" ? (
        <button className="wallet" onClick={() => setOpen(!open)} title={`${ada(demoBalance)} ADA (simulated)`}>
          <span className="dot on" />
          <span>simulation wallet</span>
          <span className="bal">{ada(demoBalance, 0)} ADA</span>
        </button>
      ) : !live.ctx ? (
        <div style={{ position: "relative" }}>
          <button className="wallet" onClick={() => setOpen(!open)}>
            <span className="dot" />
            {live.connecting ? "Connecting wallet…" : "Connect wallet"}
            <span className="faint">{wallets.length}</span>
          </button>
          {open ? (
            <div className="docket" style={{ position: "absolute", right: 0, top: 34, minWidth: 210, zIndex: 40 }}>
              {deployment.deployment === null ? (
                <div className="docket-row" style={{ whiteSpace: "normal" }}>
                  Preprod is not configured here. Run <span className="mono">just frontend</span>{" "}
                  locally to open the Preprod board.
                </div>
              ) : wallets.length === 0 ? (
                <div className="docket-row" style={{ whiteSpace: "normal" }}>
                  No CIP-30 wallet in this browser. Install Lace, Eternl or Nami.
                </div>
              ) : (
                wallets.map((w) => (
                  <button
                    key={w.id}
                    className="docket-row"
                    style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid var(--rule-soft)", cursor: "pointer", textAlign: "left" }}
                    onClick={() => live.connect(w.id)}
                  >
                    {w.name}
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <button className="wallet" title={live.ctx.snapshot?.address}>
          <span className="dot on" />
          <span>{shortAddress(live.ctx.snapshot?.address ?? "connected")}</span>
          <span className="bal">{live.ctx.snapshot ? ada(live.ctx.snapshot.walletBalance) : "…"} ADA</span>
        </button>
      )}

      <button className="theme-btn" onClick={() => setReceipts(true)} title="The real Preprod loan-desk transactions">
        View Preprod receipts
      </button>

      {mode === "live" && deployment.deployment && (!live.ctx || !live.ctx.snapshot || live.ctx.error) ? (
        <button className="theme-btn" onClick={() => setBoard(true)} title="Read Preprod without a wallet">
          Preprod board
        </button>
      ) : null}

      {board && deployment.deployment ? (
        <PreprodBoard deployment={deployment.deployment} onClose={() => setBoard(false)} />
      ) : null}

      {receipts ? <Receipts onClose={() => setReceipts(false)} /> : null}

      {mode === "live" && live.error ? <span className="tiny verm">{live.error}</span> : null}
    </div>
  );
}

// ————— hooks —————

function useDeployment() {
  const [deployment, setDeployment] = useState<DeploymentFile | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    loadDeployment().then((d) => {
      setDeployment(d);
      setChecked(true);
    });
  }, []);
  return { deployment, checked };
}

function useLive(deployment: DeploymentFile | null, mode: "demo" | "live") {
  const [ctx, setCtx] = useState<LiveCtx | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const refresh = async (session = ctx?.session) => {
    if (!session || modeRef.current !== "live") return;
    try {
      const snapshot = await session.snapshot();
      // A late read from a previous selection must not overwrite the session.
      if (modeRef.current !== "live") return;
      setCtx((c) => (c && c.session === session ? { ...c, snapshot, error: null } : c));
      setError(null);
    } catch (e) {
      setError(msg(e));
      setCtx((c) => (c && c.session === session ? { ...c, error: msg(e) } : c));
    }
  };

  const connect = async (walletName: string) => {
    if (!deployment) return;
    setConnecting(true);
    setError(null);
    try {
      const session = await LiveSession.connect(walletName, deployment);
      const next: LiveCtx = { deployment, session, snapshot: null, error: null, refresh: () => refresh(session) };
      setCtx(next);
      setConnecting(false);
      const snapshot = await session.snapshot();
      setCtx(modeRef.current === "live" ? { ...next, snapshot } : next);
    } catch (e) {
      setError(msg(e));
    } finally {
      setConnecting(false);
    }
  };

  useEffect(() => {
    if (mode !== "live" || !ctx) return;
    const session = ctx.session;
    const id = window.setInterval(() => void refresh(session), 15_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ctx?.session]);

  return { ctx, connecting, error, connect, refresh: () => refresh() };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
