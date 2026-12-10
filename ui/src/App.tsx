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
  const liveState = useLive(deploymentState.deployment);
  const d = useDemo();
  const reduce = useStill();
  const stageRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // AnimatePresence unmounts the previous screen before mounting the next,
    // so wait out the 340 ms transition before focusing the new heading.
    const id = window.setTimeout(() => {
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
  const activeMode = mode === "live" && live ? "live" : "demo";
  // Screens only see the connected session in Live mode. Returning to
  // Simulation must restore the local session and never touch the wallet.
  const activeLive = activeMode === "live" ? live : null;
  const paused = activeMode === "live" ? live?.snapshot?.settings.paused ?? false : d.params.paused;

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
              <span className={`chip mode-chip ${activeMode === "live" ? "green" : "plain"}`}>
                <span className="pip" />
                {activeMode === "live" ? `live · ${live!.deployment.network}` : "Simulation"}
              </span>
              <span className={`chip ${paused ? "verm" : "plain"}`}>{paused ? "paused" : "open"}</span>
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

            {activeMode === "demo" ? (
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
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={reduce ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -10 }}
            transition={{ duration: 0.34, ease: [0.22, 0.7, 0.2, 1] }}
          >
            {tab === "overview" && <Overview go={setTab} live={activeLive} demoState={d} />}
            {tab === "deposit" && <Deposit live={activeLive} demoState={d} go={setTab} />}
            {tab === "bonds" && <Bonds live={activeLive} demoState={d} go={setTab} />}
            {tab === "loans" && <Loans live={activeLive} demoState={d} />}
            {tab === "governance" && <Governance live={activeLive} demoState={d} />}
          </motion.div>
        </AnimatePresence>

        <div className="spread" style={{ marginTop: 44, paddingTop: 12, borderTop: "1px solid var(--rule)" }}>
          <span className="mini-label">Aiken validators · CIP-113 · contracts-library</span>
          <span className="mini-label">
            {activeMode === "demo" ? "simulated ledger — no funds move" : "every action is a transaction"}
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
        <button data-on={mode === "demo"} onClick={() => setMode("demo")}>Demo</button>
        <button
          data-on={mode === "live"}
          onClick={() => setMode("live")}
          title={deployment.deployment ? "Live mode" : "Serve ui/public/deployment.json to enable live mode"}
        >
          Live
        </button>
      </div>

      {mode === "demo" ? (
        <button className="wallet" onClick={() => setOpen(!open)} title={`${ada(demoBalance)} ADA (simulated)`}>
          <span className="dot on" />
          <span>demo wallet</span>
          <span className="bal">{ada(demoBalance, 0)} ADA</span>
        </button>
      ) : !live.ctx ? (
        <div style={{ position: "relative" }}>
          <button className="wallet" onClick={() => setOpen(!open)}>
            <span className="dot" />
            {live.connecting ? "connecting…" : "connect wallet"}
            <span className="faint">{wallets.length}</span>
          </button>
          {open ? (
            <div className="docket" style={{ position: "absolute", right: 0, top: 34, minWidth: 210, zIndex: 40 }}>
              {deployment.deployment === null ? (
                <div className="docket-row" style={{ whiteSpace: "normal" }}>
                  This hosted copy is the simulated demo. Live mode runs locally:{" "}
                  <span className="mono">just frontend</span>, then Live → connect a CIP-30 wallet
                  (Eternl, Lace, Nami).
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

      <button className="theme-btn" onClick={() => setReceipts(true)} title="The real preprod loan-desk transactions">
        View preprod receipts
      </button>

      {mode === "live" && !live.ctx && deployment.deployment ? (
        <button className="theme-btn" onClick={() => setBoard(true)} title="Read preprod without a wallet">
          preprod board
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

function useLive(deployment: DeploymentFile | null) {
  const [ctx, setCtx] = useState<LiveCtx | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async (session = ctx?.session) => {
    if (!session) return;
    try {
      const snapshot = await session.snapshot();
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
      const snapshot = await session.snapshot();
      setCtx({ ...next, snapshot });
      const id = setInterval(() => void refresh(session), 15_000);
      window.addEventListener("beforeunload", () => clearInterval(id), { once: true });
    } catch (e) {
      setError(msg(e));
    } finally {
      setConnecting(false);
    }
  };

  return { ctx, connecting, error, connect, refresh: () => refresh() };
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
