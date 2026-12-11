import { useState } from "react";
import { motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import type { LiveCtx } from "../App.js";
import { COUPON_PER_STEP, debtOf, deadlineOf, demo, stepsElapsed, useNow, type DemoState } from "../lib/demo.js";
import { ada, countdown, explorerBaseFor, pct } from "../lib/format.js";
import { AnimatedNumber, Reveal } from "../components/Ink.js";
import { TxModal } from "../components/Bits.js";

type TxState = { title: string; stage: "building" | "success" | "error"; hash?: string; error?: string; simulated?: boolean };

export default function Loans({ live, demoState }: { live: LiveCtx | null; demoState: DemoState }) {
  const t = useNow();
  const reduce = useStill();
  const liveMode = live !== null && live.snapshot !== null;
  const paused = liveMode ? live!.snapshot!.settings.paused : demoState.params.paused;
  const params = liveMode
    ? {
        interestBpsPerStep: live!.snapshot!.settings.interestBpsPerStep,
        maxLtvBps: live!.snapshot!.settings.maxLtvBps,
        loanTermSteps: live!.snapshot!.settings.loanTermSteps,
        paused,
      }
    : demoState.params;

  const [collateral, setCollateral] = useState(300);
  const [principal, setPrincipal] = useState(100);
  const [fundAmount, setFundAmount] = useState(1000);
  const [tx, setTx] = useState<TxState | null>(null);

  const pool = liveMode ? Number(live!.snapshot!.pool) : demoState.pool;
  const demoOpen = demoState.loans.filter((l) => !l.repaidAt && !l.liquidatedAt);
  const borrowed = liveMode
    ? live!.snapshot!.escrows.reduce((a, e) => a + Number(e.datum.principal), 0)
    : demoOpen.reduce((a, l) => a + l.principal, 0);
  const loanStepMs = demoState.stepMs;
  const liveInterval = live?.session.deployment.interval ?? 10_000;
  const ltvBps = collateral > 0 ? Math.round((principal * 10_000) / collateral) : 0;
  const overLimit = ltvBps > params.maxLtvBps;
  const interest = Math.floor((principal * 1_000_000 * params.interestBpsPerStep * params.loanTermSteps) / 10_000);
  const debtAtMaturity = principal * 1_000_000 + interest;
  const utilisation = Math.round((borrowed / Math.max(1, borrowed + pool)) * 100);

  // Simulation only: compare the simulated vault balance with its remaining obligations.
  const activeBonds = liveMode ? [] : demoState.bonds.filter((b) => !b.principalRedeemed);
  const couponsPerStep = activeBonds.length * COUPON_PER_STEP;
  const reserve = liveMode ? 0 : demoState.bondVault;
  const outstanding = liveMode
    ? 0
    : activeBonds.reduce((acc, b) => {
        const remaining = b.coupons.slice(b.claimed).reduce((x, y) => x + y, 0);
        return acc + remaining + (b.principalRedeemed ? 0 : b.principal);
      }, 0);
  const coverage = !liveMode && outstanding > 0 ? reserve / outstanding : null;
  const barMax = Math.max(reserve, outstanding, 1);

  const run = async (title: string, fn: () => Promise<string | null>) => {
    setTx({ title, stage: "building", simulated: !liveMode });
    try {
      const hash = await fn();
      setTx({ title, stage: "success", hash: hash ?? undefined, simulated: !liveMode });
    } catch (e) {
      setTx({ title, stage: "error", error: e instanceof Error ? e.message : String(e), simulated: !liveMode });
    }
  };

  const open = () => {
    const token = `loan-${Math.random().toString(36).slice(2, 6)}`;
    if (liveMode) {
      void run("Open loan", () => live!.session.openLoan({ tokenName: token, collateralAda: collateral, principalAda: principal }));
      return;
    }
    setTx({ title: "Open loan", stage: "building", simulated: true });
    setTimeout(() => {
      const res = demo.openLoan(collateral * 1_000_000, principal * 1_000_000, token);
      setTx(res.ok ? { title: "Open loan", stage: "success", simulated: true } : { title: "Open loan", stage: "error", error: res.error, simulated: true });
    }, 620);
  };

  const fund = () => {
    if (liveMode) {
      void run("Fund pool", () => live!.session.fundPool(fundAmount));
      return;
    }
    setTx({ title: "Fund pool", stage: "building", simulated: true });
    setTimeout(() => {
      demo.fundPool(fundAmount * 1_000_000);
      setTx({ title: "Fund pool", stage: "success", simulated: true });
    }, 480);
  };

  return (
    <>
      <div className="page-head">
        <div className="kicker">Chapter IV · loan docket</div>
        <h1 className="display" style={{ fontSize: "clamp(34px,4vw,52px)" }}>
          The other side of the <em>desk</em>.
        </h1>
        <p className="lede">
          Borrow ADA against ADA collateral. Repayment returns the full collateral and pays
          principal plus accrued interest into the loan pool. After the deadline, liquidation can
          pay debt from collateral and return any surplus to the borrower. Desk interest stays in
          the pool.
        </p>
      </div>

      <Reveal>
        <div className="grid cols-4" style={{ marginBottom: 20 }}>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Pool available</span>
              <span className="figure-value"><AnimatedNumber value={pool / 1e6} format={(n) => Math.round(n).toLocaleString("en-US")} /><span className="unit">ADA</span></span>
              <span className="figure-sub">permissionless funding</span>
            </div>
          </div>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">On loan</span>
              <span className="figure-value"><AnimatedNumber value={borrowed / 1e6} format={(n) => Math.round(n).toLocaleString("en-US")} /><span className="unit">ADA</span></span>
              <span className="figure-sub">{liveMode ? live!.snapshot!.escrows.length : demoOpen.length} open notes</span>
            </div>
          </div>
          <div className="sheet">
            <UtilisationGauge value={utilisation} />
          </div>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Interest</span>
              <span className="figure-value"><AnimatedNumber value={params.interestBpsPerStep / 100} format={(n) => n.toFixed(2)} /><span className="unit">%/step</span></span>
              <span className="figure-sub">{params.loanTermSteps}-step term · linear</span>
            </div>
          </div>
        </div>
      </Reveal>

      <div className="grid cols-2" style={{ marginBottom: 20, alignItems: "start" }}>
        <Reveal>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Open a loan</h2>
              <span className={`chip ${paused ? "verm" : "plain"}`}>{paused ? "paused" : "lending open"}</span>
            </div>

            <div className="grid cols-2" style={{ gap: 16 }}>
              <div className="field">
                <label>Collateral · ADA</label>
                <input className="input" value={collateral} onChange={(e) => setCollateral(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} />
              </div>
              <div className="field">
                <label>Borrow · ADA</label>
                <input className="input" value={principal} onChange={(e) => setPrincipal(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} />
              </div>
            </div>

            <div className="spread" style={{ marginTop: 4 }}>
              <span className="mini-label">loan-to-value</span>
              <span className="num" style={{ fontSize: 12, color: overLimit ? "var(--verm)" : "var(--green)" }}>
                {pct(ltvBps, 1)} <span className="faint">of {pct(params.maxLtvBps, 0)} max</span>
              </span>
            </div>
            <div className="meter" style={{ marginTop: 8, height: 7 }}>
              <motion.i
                animate={{ width: `${Math.min(100, (ltvBps / Math.max(1, params.maxLtvBps)) * 100)}%` }}
                transition={{ type: "spring", stiffness: 80, damping: 20 }}
                style={{ background: overLimit ? "var(--verm)" : "var(--green)" }}
              />
            </div>

            <table className="ledger" style={{ marginTop: 16 }}>
              <tbody>
                <tr><td className="dim">Interest at maturity</td><td className="num">{(interest / 1e6).toFixed(2)} ADA</td></tr>
                <tr><td className="dim">Debt at maturity</td><td className="num" style={{ fontWeight: 600 }}>{(debtAtMaturity / 1e6).toFixed(2)} ADA</td></tr>
                <tr><td className="dim">Term</td><td className="num">{params.loanTermSteps} steps · {liveMode ? "on-chain interval" : countdown(params.loanTermSteps * loanStepMs)}</td></tr>
              </tbody>
            </table>

            {overLimit ? (
              <div className="note warn" style={{ marginTop: 12 }}>
                This loan exceeds the current loan-to-value limit. Reduce the amount borrowed or add
                collateral.
              </div>
            ) : null}

            <button className="btn primary block" style={{ marginTop: 16 }} disabled={paused || overLimit || principal <= 0} onClick={open}>
              {paused ? "Lending paused" : `Borrow ${principal.toFixed(2)} ADA`}
            </button>
            <div className="note" style={{ marginTop: 12 }}>
              Closing the escrow requires burning the matching loan note. Repayment also requires the
              borrower's signature. Liquidation is available only after the deadline.
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="stack" style={{ gap: 18 }}>
            <div className="sheet">
              <div className="sheet-head">
                <h2 className="sheet-title">The escrow</h2>
                <span className="mini-label">schematic · not to scale</span>
              </div>
              <EscrowDiagram collateral={collateral} principal={principal} ltv={ltvBps} maxLtv={params.maxLtvBps} />
            </div>

            <div className="sheet">
              <div className="sheet-head">
                <h2 className="sheet-title">
                  {liveMode ? "Vault coverage" : "Simulated vault coverage"}
                </h2>
                <span className={`chip ${liveMode ? "plain" : coverage === null ? "plain" : coverage >= 1 ? "green" : "verm"}`} style={{ whiteSpace: "normal", textAlign: "right", maxWidth: "62%" }}>
                  {liveMode
                    ? "Not read on Preprod"
                    : coverage === null
                      ? "No active certificates"
                      : coverage >= 1
                        ? "Covers displayed obligations"
                        : "Below displayed obligations"}
                </span>
              </div>
              {liveMode ? (
                <div className="note">
                  This Preprod deployment reads the loan desk. Bond-vault balances are not read in
                  this build; coupons use the separate CIP-113 vault. Loan interest stays in the pool.
                </div>
              ) : (
                <>
                  <div className="stack" style={{ gap: 10 }}>
                    <div className="cover-row">
                      <span className="label">Simulated vault balance</span>
                      <div className="cover-bar">
                        <motion.i
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, (reserve / barMax) * 100)}%` }}
                          transition={{ duration: 0.8, ease: "easeOut" }}
                          style={{ background: "var(--green)" }}
                        />
                      </div>
                      <span className="val">{ada(reserve)} ADA</span>
                    </div>
                    <div className="cover-row">
                      <span className="label">Remaining simulated obligations</span>
                      <div className="cover-bar">
                        <motion.i
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(100, (outstanding / barMax) * 100)}%` }}
                          transition={{ duration: 0.8, ease: "easeOut", delay: 0.1 }}
                          style={{ background: "var(--verm)" }}
                        />
                      </div>
                      <span className="val">{ada(outstanding)} ADA</span>
                    </div>
                    <div className="spread" style={{ marginTop: 2 }}>
                      <span className="mini-label">Vault balance / displayed obligations</span>
                      <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>
                        {coverage === null
                          ? "—"
                          : coverage >= 9.99
                            ? ">999%"
                            : `${(coverage * 100).toFixed(0)}%`}
                      </span>
                    </div>
                  </div>
                  <div className="note" style={{ marginTop: 12 }}>
                    This compares simulated vault balances with unclaimed coupons and outstanding
                    principal. It excludes claimed coupons awaiting redemption. Loan interest stays in
                    the separate pool.
                  </div>
                </>
              )}
            </div>

            <div className="sheet">
              <div className="sheet-head">
                <h2 className="sheet-title">Fund the pool</h2>
                <span className="mini-label">permissionless</span>
              </div>
              <div className="grid cols-2" style={{ gap: 16, alignItems: "end" }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>Amount · ADA</label>
                  <input className="input" value={fundAmount} onChange={(e) => setFundAmount(Number(e.target.value.replace(/[^\d.]/g, "")) || 0)} />
                </div>
                <button className="btn cobalt" onClick={fund} disabled={fundAmount <= 0}>Add to pool</button>
              </div>
              <div className="note" style={{ marginTop: 14 }}>
                Any UTxO carrying <span className="mono">PoolDatum</span> at the desk address joins the
                pool; spends are gated by the desk validator.
              </div>
            </div>
          </div>
        </Reveal>
      </div>

      <Reveal>
        <div className="sheet">
          <div className="sheet-head">
            <h2 className="sheet-title">Open positions</h2>
            <span className="mini-label">{liveMode ? "read from live escrows" : "simulated book"}</span>
          </div>
          <div className="positions-table" style={{ overflowX: "auto" }}>
            <table className="ledger" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th>Note</th>
                  <th>Borrower</th>
                  <th className="num">Collateral</th>
                  <th className="num">Principal</th>
                  <th className="num">Steps</th>
                  <th className="num">Debt now</th>
                  <th className="num">Deadline</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {liveMode
                  ? live!.snapshot!.escrows.map((e) => {
                      const d = e.datum;
                      const steps = stepsElapsed(d.openedAt, liveInterval, d.termSteps, t);
                      const debt = d.principal + (d.principal * BigInt(d.rateBps) * BigInt(steps)) / 10_000n;
                      const deadline = d.openedAt + d.termSteps * liveInterval;
                      const after = t >= deadline + 1;
                      const isMine = d.borrower === live!.snapshot!.keyHash;
                      // Key exits by the escrow's exact unit: two notes can share
                      // a label and differ by policy.
                      const unit = d.notePolicy + d.tokenName;
                      const label = live!.session.labelForUnit(unit);
                      const hasNote = live!.session.hasNoteForUnit(unit);
                      const missingNote =
                        "This browser has no saved parameters for this loan note. Use the browser profile that opened the loan, or recover the note parameters with the CLI.";
                      const key = `${e.utxo.txHash}#${e.utxo.outputIndex}`;
                      return (
                        <tr key={key}>
                          <td className="num" style={{ fontSize: 11 }}>{label ?? d.tokenName.slice(0, 10) + "…"}</td>
                          <td>{isMine ? "you" : d.borrower.slice(0, 8) + "…"}</td>
                          <td className="num">{ada(d.collateral)}</td>
                          <td className="num">{ada(d.principal)}</td>
                          <td className="num">{steps}/{d.termSteps}</td>
                          <td className="num">{ada(debt)}</td>
                          <td className="num">{after ? <span className="verm">passed</span> : countdown(deadline - t)}</td>
                          <td className="num">
                            {isMine ? (
                              <button className="btn primary small" disabled={!hasNote} onClick={() => void run("Repay loan", () => live!.session.repay(unit))}>
                                Repay
                              </button>
                            ) : after ? (
                              <button className="btn small" disabled={!hasNote} onClick={() => void run("Liquidate", () => live!.session.liquidate(unit))}>
                                Liquidate
                              </button>
                            ) : <span className="chip plain" style={{ transform: "none" }}>open</span>}
                            {!hasNote ? <div className="exit-missing">{missingNote}</div> : null}
                          </td>
                        </tr>
                      );
                    })
                  : demoState.loans.map((loan) => {
                      const closed = Boolean(loan.repaidAt || loan.liquidatedAt);
                      const debt = debtOf(loan, demoState.params, loanStepMs, t);
                      const steps = stepsElapsed(loan.openedAt, loanStepMs, demoState.params.loanTermSteps, t);
                      const deadline = deadlineOf(loan, demoState.params, loanStepMs);
                      const after = t >= deadline + 1;
                      const isMine = loan.borrower === demoState.persona;
                      return (
                        <tr key={loan.id} style={{ opacity: closed ? 0.45 : 1 }}>
                          <td className="num" style={{ fontSize: 11 }}>{loan.tokenName}</td>
                          <td>{isMine ? "you" : loan.ownerLabel ?? "desk"}</td>
                          <td className="num">{ada(loan.collateral)}</td>
                          <td className="num">{ada(loan.principal)}</td>
                          <td className="num">{steps}/{demoState.params.loanTermSteps}</td>
                          <td className="num">{ada(debt)}</td>
                          <td className="num">{closed ? <span className="faint">{loan.repaidAt ? "repaid" : "liquidated"}</span> : after ? <span className="verm">passed</span> : countdown(deadline - t)}</td>
                          <td className="num">
                            {closed ? <span className="faint">—</span> : isMine ? (
                              <button className="btn primary small" onClick={() => void run("Repay loan", async () => { const r = demo.repayLoan(loan.id); if (!r.ok) throw new Error(r.error); return null; })}>
                                Repay {ada(debt)} ADA
                              </button>
                            ) : after ? (
                              <button className="btn small" onClick={() => void run("Liquidate", async () => { const r = demo.liquidateLoan(loan.id); if (!r.ok) throw new Error(r.error); return null; })}>
                                Liquidate
                              </button>
                            ) : <span className="chip plain" style={{ transform: "none" }}>open</span>}
                          </td>
                        </tr>
                      );
                    })}
                {(liveMode ? live!.snapshot!.escrows.length === 0 : demoState.loans.length === 0) ? (
                  <tr><td colSpan={8} className="faint">No positions on the book.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="positions-cards">
            {liveMode
              ? live!.snapshot!.escrows.map((e) => {
                  const d = e.datum;
                  const steps = stepsElapsed(d.openedAt, liveInterval, d.termSteps, t);
                  const debt = d.principal + (d.principal * BigInt(d.rateBps) * BigInt(steps)) / 10_000n;
                  const deadline = d.openedAt + d.termSteps * liveInterval;
                  const after = t >= deadline + 1;
                  const isMine = d.borrower === live!.snapshot!.keyHash;
                  const unit = d.notePolicy + d.tokenName;
                  const label = live!.session.labelForUnit(unit);
                  const hasNote = live!.session.hasNoteForUnit(unit);
                  return (
                    <div className="sheet thin" key={`${e.utxo.txHash}#${e.utxo.outputIndex}`}>
                      <div className="spread">
                        <span className="num small">{label ?? d.tokenName.slice(0, 10) + "…"}</span>
                        <span className="chip plain" style={{ transform: "none" }}>{isMine ? "you" : d.borrower.slice(0, 8) + "…"}</span>
                      </div>
                      <div className="serif" style={{ fontSize: 24, marginTop: 6 }}>
                        {ada(d.principal)} ADA <span className="dim small">borrowed</span>
                      </div>
                      <div className="dim small" style={{ marginTop: 2 }}>
                        {ada(d.collateral)} ADA locked · {ada(debt)} ADA due ·{" "}
                        {after ? "deadline passed" : countdown(deadline - t)}
                      </div>
                      <div style={{ marginTop: 10 }}>
                        {isMine ? (
                          <button className="btn primary small" disabled={!hasNote} onClick={() => void run("Repay loan", () => live!.session.repay(unit))}>
                            Repay {ada(debt)} ADA
                          </button>
                        ) : after ? (
                          <button className="btn small" disabled={!hasNote} onClick={() => void run("Liquidate", () => live!.session.liquidate(unit))}>
                            Liquidate
                          </button>
                        ) : <span className="chip plain" style={{ transform: "none" }}>open</span>}
                        {!hasNote ? (
                          <div className="exit-missing">
                            This browser has no saved parameters for this loan note. Use the browser
                            profile that opened the loan, or recover the note parameters with the CLI.
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              : demoState.loans.map((loan) => {
                  const closed = Boolean(loan.repaidAt || loan.liquidatedAt);
                  const debt = debtOf(loan, demoState.params, loanStepMs, t);
                  const deadline = deadlineOf(loan, demoState.params, loanStepMs);
                  const after = t >= deadline + 1;
                  const isMine = loan.borrower === demoState.persona;
                  return (
                    <div className="sheet thin" key={loan.id} style={{ opacity: closed ? 0.45 : 1 }}>
                      <div className="spread">
                        <span className="num small">{loan.tokenName}</span>
                        <span className="chip plain" style={{ transform: "none" }}>{isMine ? "you" : loan.ownerLabel ?? "desk"}</span>
                      </div>
                      <div className="serif" style={{ fontSize: 24, marginTop: 6 }}>
                        {ada(loan.principal)} ADA <span className="dim small">borrowed</span>
                      </div>
                      <div className="dim small" style={{ marginTop: 2 }}>
                        {ada(loan.collateral)} ADA locked · {ada(debt)} ADA due ·{" "}
                        {closed ? (loan.repaidAt ? "repaid" : "liquidated") : after ? "deadline passed" : countdown(deadline - t)}
                      </div>
                      <div style={{ marginTop: 10 }}>
                        {closed ? <span className="faint small">—</span> : isMine ? (
                          <button className="btn primary small" onClick={() => void run("Repay loan", async () => { const r = demo.repayLoan(loan.id); if (!r.ok) throw new Error(r.error); return null; })}>
                            Repay {ada(debt)} ADA
                          </button>
                        ) : after ? (
                          <button className="btn small" onClick={() => void run("Liquidate", async () => { const r = demo.liquidateLoan(loan.id); if (!r.ok) throw new Error(r.error); return null; })}>
                            Liquidate
                          </button>
                        ) : <span className="chip plain" style={{ transform: "none" }}>open</span>}
                      </div>
                    </div>
                  );
                })}
          </div>
        </div>
      </Reveal>

      {tx ? (
        <TxModal
          title={tx.simulated ? `${tx.title} (simulated)` : tx.title}
          state={tx.stage}
          hash={tx.hash}
          error={tx.error}
          statusText={tx.simulated ? "Recorded in Simulation" : tx.stage === "success" ? "Submitted · awaiting inclusion" : undefined}
          onClose={() => { setTx(null); void live?.refresh(); }}
          explorerBase={tx.simulated ? undefined : explorerBaseFor(live?.deployment.network)}
        />
      ) : null}
    </>
  );
}

function UtilisationGauge({ value }: { value: number }) {
  const reduce = useStill();
  const r = 42;
  const c = 2 * Math.PI * r;
  return (
    <div className="spread" style={{ height: "100%" }}>
      <div className="gauge" style={{ width: 104, height: 104 }}>
        <svg width="104" height="104" viewBox="0 0 104 104">
          <circle cx="52" cy="52" r={r} fill="none" stroke="var(--rule-soft)" strokeWidth="7" style={{ stroke: "var(--rule-soft)" }} />
          <motion.circle
            cx="52"
            cy="52"
            r={r}
            fill="none"
            stroke="var(--cobalt)"
            strokeWidth="7"
            strokeLinecap="butt"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c - (c * Math.min(100, value)) / 100 }}
            transition={{ duration: reduce ? 0 : 1.1, ease: [0.22, 0.7, 0.2, 1] }}
          />
        </svg>
        <div className="gauge-center">
          <div className="v"><AnimatedNumber value={value} format={(n) => `${Math.round(n)}`} /></div>
          <div className="k">used</div>
        </div>
      </div>
      <div className="stack" style={{ gap: 4, flex: 1 }}>
        <span className="figure-label">Utilisation</span>
        <span className="figure-sub">principal / pool + principal</span>
      </div>
    </div>
  );
}

/** A drafting-style schematic of the collateral lock-up. */
function EscrowDiagram({ collateral, principal, ltv, maxLtv }: { collateral: number; principal: number; ltv: number; maxLtv: number }) {
  const reduce = useStill();
  const safe = ltv <= maxLtv;
  return (
    <svg viewBox="0 0 460 190" width="100%" role="img" aria-label="Escrow schematic">
      {/* pavement grid */}
      <g stroke="var(--rule-soft)" strokeWidth="1" style={{ stroke: "var(--rule-soft)" }}>
        {Array.from({ length: 12 }).map((_, i) => (
          <line key={`v${i}`} x1={20 + i * 38} y1="12" x2={20 + i * 38} y2="178" />
        ))}
        {Array.from({ length: 5 }).map((_, i) => (
          <line key={`h${i}`} x1="12" y1={20 + i * 36} x2="448" y2={20 + i * 36} />
        ))}
      </g>

      {/* wallet box */}
      <motion.g initial={reduce ? false : { opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }}>
        <rect x="24" y="48" width="112" height="88" fill="var(--sheet-2)" stroke="var(--ink)" strokeWidth="1.5" />
        <text x="34" y="68" fontFamily="var(--mono)" fontSize="8" fill="var(--faint)" letterSpacing="1.5">BORROWER</text>
        <text x="34" y="92" fontFamily="var(--serif)" fontSize="20" fill="var(--ink)">{principal}</text>
        <text x="34" y="106" fontFamily="var(--mono)" fontSize="8" fill="var(--faint)">ADA BORROWED</text>
        <text x="34" y="126" fontFamily="var(--mono)" fontSize="8" fill="var(--ink-2)">note NFT</text>
      </motion.g>

      {/* escrow box */}
      <motion.g initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }}>
        <rect x="196" y="34" width="132" height="116" fill="var(--sheet)" stroke="var(--ink)" strokeWidth="1.5" />
        <text x="208" y="52" fontFamily="var(--mono)" fontSize="8" fill="var(--faint)" letterSpacing="1.5">LOAN ESCROW</text>
        <text x="208" y="80" fontFamily="var(--serif)" fontSize="22" fill="var(--ink)">{collateral}</text>
        <text x="208" y="94" fontFamily="var(--mono)" fontSize="8" fill="var(--faint)">ADA COLLATERAL</text>
        <text x="208" y="118" fontFamily="var(--mono)" fontSize="8" fill="var(--ink-2)">LoanEscrowDatum</text>
        <text x="208" y="132" fontFamily="var(--mono)" fontSize="8" fill={safe ? "var(--green)" : "var(--verm)"}>
          LTV {(ltv / 100).toFixed(1)}% / {(maxLtv / 100).toFixed(0)}%
        </text>
      </motion.g>

      {/* pool */}
      <motion.g initial={reduce ? false : { opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5, delay: 0.2 }}>
        <rect x="370" y="58" width="64" height="68" fill="var(--sheet-2)" stroke="var(--ink)" strokeWidth="1.5" />
        <text x="379" y="76" fontFamily="var(--mono)" fontSize="7.5" fill="var(--faint)">POOL</text>
        <text x="379" y="98" fontFamily="var(--serif)" fontSize="16" fill="var(--ink)">§</text>
        <text x="379" y="114" fontFamily="var(--mono)" fontSize="7" fill="var(--faint)">PoolDatum</text>
      </motion.g>

      {/* dimension lines + flow arrows */}
      <g stroke="var(--ink-2)" strokeWidth="1">
        <line x1="136" y1="92" x2="196" y2="92" strokeDasharray="3 3" />
        <path d="M188 88l8 4-8 4" fill="var(--ink-2)" stroke="none" />
        <line x1="328" y1="92" x2="370" y2="92" strokeDasharray="3 3" />
        <path d="M362 88l8 4-8 4" fill="var(--ink-2)" stroke="none" />
        <line x1="196" y1="160" x2="328" y2="160" />
        <path d="M196 160l6-3v6z" fill="var(--ink)" stroke="none" />
        <path d="M328 160l-6-3v6z" fill="var(--ink)" stroke="none" />
        <line x1="196" y1="155" x2="196" y2="165" />
        <line x1="328" y1="155" x2="328" y2="165" />
      </g>
      <text x="196" y="176" fontFamily="var(--mono)" fontSize="7.5" fill="var(--faint)">LOCKED UNTIL REPAY OR DEADLINE</text>

      {/* due/overdue mark */}
      {!safe ? (
        <g>
          <rect x="196" y="10" width="132" height="16" fill="var(--verm-soft)" stroke="var(--verm)" />
          <text x="204" y="21" fontFamily="var(--mono)" fontSize="8" fill="var(--verm)">LTV EXCEEDS LIMIT</text>
        </g>
      ) : null}
    </svg>
  );
}
