import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { availableWallets, loadDeployment, type DeploymentFile } from "./lib/chain.js";
import { useLive } from "./lib/live.js";
import { focusHeading } from "./lib/dialog.js";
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

export type { LiveCtx } from "./lib/live.js";
type Mode = "demo" | "live";

const today = () =>
  new Date()
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [mode, setMode] = useState<Mode>("demo");
  const deploymentState = useDeployment();
  const liveState = useLive(deploymentState.deployment);
  const d = useDemo();
  const reduce = useStill();
  const headingRequest = useRef(false);
  const go = (next: Tab) => {
    if (next === tab) return;
    headingRequest.current = true;
    setTab(next);
  };
  const selectMode = (next: Mode) => {
    if (next === mode) return;
    if (next === "demo") liveState.clear();
    setMode(next);
  };
  const switchToSimulation = () => {
    headingRequest.current = true;
    selectMode("demo");
  };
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

  const live = mode === "live" ? liveState.ctx : null;
  const stale = Boolean(live?.error);
  const paused = mode === "demo" ? d.params.paused : live?.snapshot.settings.paused;
  const gated = mode === "live" && !live;

  return (
    <div className="shell">
      <Backdrop />
      <header className="masthead">
        <div className="masthead-inner">
          <div className="masthead-top">
            <button className="wordmark" onClick={() => go("overview")} aria-label="Bondra — the desk">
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
                {mode === "live" ? (stale ? "Preprod · stale" : "Preprod") : "Simulation"}
              </span>
              {paused !== undefined ? (
                <span className={`chip ${paused ? "verm" : "plain"}`}>{paused ? "paused" : "open"}</span>
              ) : null}
              <span className="rule-v" />
              <span className="num" style={{ letterSpacing: "0.12em" }}>{today()}</span>
              <span className="rule-v" />
              <WalletPanel key={mode} mode={mode} setMode={selectMode} deployment={deploymentState.deployment} live={liveState} demoBalance={d.balance} />
            </div>
          </div>

          <div className="spread" style={{ gap: 20 }}>
            <nav className="tabbar" aria-label="Sections">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  className="tab"
                  data-active={tab === t.id}
                  aria-current={tab === t.id ? "page" : undefined}
                  onClick={() => go(t.id)}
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

      <main className="stage">
        {stale ? (
          <div className="note warn" style={{ marginBottom: 16 }}>
            <span role="status">Could not refresh Preprod. Showing the last successful read.</span>
            <button className="btn small" style={{ marginLeft: 10 }} onClick={liveState.refresh}>
              Retry Preprod
            </button>
          </div>
        ) : null}
        <AnimatePresence key={`${mode}:${gated}`} mode="wait">
          <Screen key={tab} still={reduce} focusRequest={headingRequest}>
            {gated ? (
              <PreprodGate
                checked={deploymentState.checked}
                deployment={deploymentState.deployment}
                connecting={liveState.connecting}
                error={liveState.error}
                connected={liveState.session !== null}
                onConnect={liveState.connect}
                onRetry={liveState.refresh}
                onSwitchSimulation={switchToSimulation}
              />
            ) : live && (tab === "deposit" || tab === "bonds") ? (
              <PreprodBondNotice onSwitchSimulation={switchToSimulation} />
            ) : (
              <>
                {tab === "overview" && <Overview go={go} live={live} demoState={d} />}
                {tab === "deposit" && <Deposit demoState={d} go={go} />}
                {tab === "bonds" && <Bonds demoState={d} go={go} />}
                {tab === "loans" && <Loans key={live?.walletSession} live={live} demoState={d} />}
                {tab === "governance" && <Governance key={live?.walletSession} live={live} demoState={d} />}
              </>
            )}
          </Screen>
        </AnimatePresence>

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

function Screen({ still, focusRequest, children }: {
  still: boolean;
  focusRequest: { current: boolean };
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!focusRequest.current) return;
    focusRequest.current = false;
    focusHeading(ref.current);
  }, [focusRequest]);
  return (
    <motion.div
      ref={ref}
      initial={still ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={still ? undefined : { opacity: 0, y: -10 }}
      transition={{ duration: 0.34, ease: [0.22, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

function WalletPanel({
  mode,
  setMode,
  deployment,
  live,
  demoBalance,
}: {
  mode: Mode;
  setMode: (m: Mode) => void;
  deployment: DeploymentFile | null;
  live: ReturnType<typeof useLive>;
  demoBalance: number;
}) {
  const [open, setOpen] = useState(false);
  const [board, setBoard] = useState(false);
  const [receipts, setReceipts] = useState(false);
  const wallets = availableWallets();
  const snapshot = live.ctx?.snapshot;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", rowGap: 8 }}>
      <div className="mode-switch">
        <button aria-pressed={mode === "demo"} data-on={mode === "demo"} onClick={() => setMode("demo")}>Simulation</button>
        <button
          aria-pressed={mode === "live"}
          data-on={mode === "live"}
          onClick={() => setMode("live")}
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
      ) : deployment ? (
        <div style={{ position: "relative" }}>
          <button className="wallet" title={snapshot?.address} aria-expanded={open} onClick={() => setOpen(!open)}>
            <span className={`dot ${snapshot ? "on" : ""}`} />
            {snapshot ? (
              <>
                <span>{shortAddress(snapshot.address)}</span>
                <span className="bal">{ada(snapshot.walletBalance)} ADA</span>
              </>
            ) : "Connect wallet"}
          </button>
          {open ? (
            <div className="docket" style={{ position: "absolute", right: 0, top: 34, minWidth: 210, zIndex: 40 }}>
              {wallets.length === 0 ? (
                <div className="docket-row" style={{ whiteSpace: "normal" }}>
                  No CIP-30 wallet in this browser. Install Lace, Eternl or Nami.
                </div>
              ) : (
                wallets.map((w) => (
                  <button
                    key={w.id}
                    className="docket-row"
                    style={{ width: "100%", background: "none", border: 0, borderBottom: "1px solid var(--rule-soft)", cursor: "pointer", textAlign: "left" }}
                    onClick={() => {
                      setOpen(false);
                      void live.connect(w.id);
                    }}
                  >
                    {w.name}
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <button className="theme-btn" onClick={() => setReceipts(true)} title="The real Preprod loan-desk transactions">
        View Preprod receipts
      </button>

      {mode === "live" && deployment ? (
        <button className="theme-btn" onClick={() => setBoard(true)} title="Read Preprod without a wallet">
          Preprod board
        </button>
      ) : null}

      {board && deployment ? (
        <PreprodBoard deployment={deployment} onClose={() => setBoard(false)} />
      ) : null}

      {receipts ? <Receipts onClose={() => setReceipts(false)} /> : null}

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
