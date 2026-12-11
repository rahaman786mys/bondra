import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import { applyParamsToScript, resolveScriptHash } from "@meshsdk/core";
import { getBundledValidators } from "bondra-off-chain";
import type { LiveCtx } from "../App.js";
import { demo, useNow, type DemoState } from "../lib/demo.js";
import { countdown, explorerBaseFor, pct } from "../lib/format.js";
import { AnimatedNumber, Guilloche, Reveal, Stamp } from "../components/Ink.js";
import { TxModal } from "../components/Bits.js";

const DESK_HASH = (() => {
  try {
    const { loanDesk } = getBundledValidators();
    const code = applyParamsToScript(loanDesk, [10_000, "11".repeat(28), "73657474696e6773"] as never, "Mesh");
    return resolveScriptHash(code, "V3");
  } catch {
    return null;
  }
})();

export default function Governance({ live, demoState }: { live: LiveCtx | null; demoState: DemoState }) {
  const t = useNow();
  const reduce = useStill();
  const liveMode = live !== null && live.snapshot !== null;
  const readState =
    live !== null && live.snapshot === null ? (live.error ? "error" : "reading") : "ok";
  const params = liveMode ? live!.snapshot!.settings : demoState.params;
  const chainPending = liveMode ? live!.snapshot!.settings.pending : null;
  const simPending = !liveMode && live === null ? demoState.pending : null;
  const [stamp, setStamp] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const [form, setForm] = useState({
    interestBpsPerStep: demoState.params.interestBpsPerStep,
    maxLtvBps: demoState.params.maxLtvBps,
    loanTermSteps: demoState.params.loanTermSteps,
  });
  const [tx, setTx] = useState<{ title: string; stage: "building" | "success" | "error"; hash?: string; error?: string; simulated?: boolean; statusText?: string } | null>(null);

  // Seed from the first successful Preprod read (or reset when leaving
  // Preprod). Ordinary refreshes keep the user's edits.
  useEffect(() => {
    if (liveMode) {
      const s = live!.snapshot!.settings;
      setForm({
        interestBpsPerStep: s.interestBpsPerStep,
        maxLtvBps: s.maxLtvBps,
        loanTermSteps: s.loanTermSteps,
      });
    } else if (live === null) {
      setForm({
        interestBpsPerStep: demoState.params.interestBpsPerStep,
        maxLtvBps: demoState.params.maxLtvBps,
        loanTermSteps: demoState.params.loanTermSteps,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveMode, live?.session]);

  const waitInclusion = async (hash: string, timeoutMs = 20_000): Promise<boolean> => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try {
        const utxos = await live!.session.provider.fetchUTxOs(hash);
        if (utxos.length > 0) return true;
      } catch {
        /* not indexed yet */
      }
      await new Promise((r) => setTimeout(r, 2_000));
    }
    return false;
  };

  const propose = async (paused: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    if (liveMode) {
      setTx({ title: "Propose Settings update", stage: "building", simulated: false });
      try {
        const proposal = await live!.session.settings.proposeSettings({ paused, ...form });
        const hash = await live!.session.submit(proposal.built);
        setTx({
          title: "Proposal submitted",
          stage: "success",
          hash,
          simulated: false,
          statusText: "Proposal submitted · awaiting inclusion",
        });
        const included = await waitInclusion(hash);
        if (included) {
          const state = await live!.session.settings.read();
          await live!.refresh();
          setTx({
            title: "Proposal included",
            stage: "success",
            hash,
            simulated: false,
            statusText: state.pending
              ? "Proposal included · pending apply"
              : "Proposal included · applied on chain",
          });
        }
      } catch (e) {
        setTx({
          title: "Proposal failed",
          stage: "error",
          error: e instanceof Error ? e.message : String(e),
          simulated: false,
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    demo.proposeParams({ paused, ...form });
    setTx({ title: "Propose (simulated)", stage: "success", simulated: true, statusText: "Recorded in Simulation" });
    busyRef.current = false;
    setBusy(false);
  };

  const apply = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    if (liveMode) {
      setTx({ title: "Apply Settings update", stage: "building", simulated: false });
      try {
        const applied = await live!.session.settings.apply();
        const hash = await live!.session.submit(applied);
        setTx({
          title: "Apply submitted",
          stage: "success",
          hash,
          simulated: false,
          statusText: "Apply submitted · awaiting inclusion",
        });
        const included = await waitInclusion(hash);
        if (included) {
          // A submitted hash is not enough: require a fresh read with no
          // pending proposal before claiming the Settings were applied.
          const state = await live!.session.settings.read();
          await live!.refresh();
          if (!state.pending) {
            setStamp((s) => s + 1);
            setTx({
              title: "Settings applied",
              stage: "success",
              hash,
              simulated: false,
              statusText: "Settings applied on Preprod",
            });
          }
        }
      } catch (e) {
        setTx({ title: "Apply failed", stage: "error", error: e instanceof Error ? e.message : String(e), simulated: false });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    const res = demo.applyParams();
    if (res.ok) setStamp((s) => s + 1);
    setTx(res.ok
      ? { title: "Apply (simulated)", stage: "success", simulated: true, statusText: "Recorded in Simulation" }
      : { title: "Apply", stage: "error", error: res.error, simulated: true });
    busyRef.current = false;
    setBusy(false);
  };

  return (
    <>
      <div className="page-head">
        <div className="kicker">Chapter V · governance & transparency</div>
        <h1 className="display" style={{ fontSize: "clamp(34px,4vw,52px)" }}>
          The <em>rulebook</em>, in plain ink.
        </h1>
        <p className="lede">
          The desk reads its rules from a ContractsLibrary Settings reference. One authorized key
          controls updates through two transactions: propose and apply.
          {liveMode ? " This Preprod instance has a configured delay of zero." : ""}
        </p>
      </div>

      <div className="grid cols-2" style={{ alignItems: "start", marginBottom: 20 }}>
        <Reveal>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Current settings</h2>
              <Stamp stamp={stamp}>
                <span className={`chip ${params.paused ? "verm" : "green"}`}>{params.paused ? "paused" : "in force"}</span>
              </Stamp>
            </div>

            <div className="grid cols-2" style={{ gap: 18, marginBottom: 18 }}>
              <div className="figure">
                <span className="figure-label">Interest</span>
                <span className="figure-value">
                  <AnimatedNumber value={params.interestBpsPerStep / 100} format={(n) => n.toFixed(2)} />
                  <span className="unit">%/STEP</span>
                </span>
              </div>
              <div className="figure">
                <span className="figure-label">Max LTV</span>
                <span className="figure-value">
                  <AnimatedNumber value={params.maxLtvBps / 100} format={(n) => n.toFixed(0)} />
                  <span className="unit">%</span>
                </span>
              </div>
            </div>

            <table className="ledger">
              <thead>
                <tr><th>Field</th><th className="num">Value</th><th className="num">Meaning</th></tr>
              </thead>
              <tbody>
                <tr><td className="mono" style={{ fontSize: 11 }}>pause_protocol</td><td className="num">{String(params.paused)}</td><td className="num faint">circuit breaker</td></tr>
                <tr><td className="mono" style={{ fontSize: 11 }}>interest_bps_per_step</td><td className="num">{params.interestBpsPerStep}</td><td className="num faint">basis points / step</td></tr>
                <tr><td className="mono" style={{ fontSize: 11 }}>max_ltv_bps</td><td className="num">{params.maxLtvBps}</td><td className="num faint">of collateral</td></tr>
                <tr><td className="mono" style={{ fontSize: 11 }}>loan_term_steps</td><td className="num">{params.loanTermSteps}</td><td className="num faint">coupon intervals</td></tr>
              </tbody>
            </table>

            <div className="note" style={{ marginTop: 14 }}>
              Encoded enveloped as <span className="mono">Constr 0 [Constr 0 [Bool, Int, Int, Int]]</span> —
              the outer single-field constructor is what the library's typed Settings validator
              admits.
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="sheet" style={{ position: "relative", overflow: "hidden" }}>
            <Guilloche size={280} className="guilloche" style={{ right: -80, top: -80, position: "absolute" }} opacity={0.1} draw={false} />
            <div className="sheet-head">
              <h2 className="sheet-title">
                {liveMode ? "Pending Preprod proposal" : "Pending simulated proposal"}
              </h2>
              <span className="mini-label">{liveMode ? "Preprod" : "Simulation"}</span>
            </div>

            {readState === "reading" ? (
              <div className="empty" style={{ padding: "26px 10px" }}>
                <div className="serif" style={{ fontSize: 22 }}>Reading Preprod Settings…</div>
              </div>
            ) : readState === "error" ? (
              <div className="empty" style={{ padding: "26px 10px" }}>
                <div className="serif" style={{ fontSize: 22 }}>Preprod Settings unavailable.</div>
                <div className="dim small" style={{ marginTop: 6 }}>{live?.error}</div>
              </div>
            ) : liveMode && chainPending ? (
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="dim small" style={{ marginBottom: 8 }}>
                  Applies after {new Date(chainPending.applyAfter).toISOString()}
                </div>
                <table className="ledger">
                  <tbody>
                    <tr><td className="dim">pause_protocol</td><td className="num">{String(chainPending.paused)}</td></tr>
                    <tr><td className="dim">interest</td><td className="num">{pct(chainPending.interestBpsPerStep)} / step</td></tr>
                    <tr><td className="dim">max LTV</td><td className="num">{pct(chainPending.maxLtvBps, 0)}</td></tr>
                    <tr><td className="dim">term</td><td className="num">{chainPending.loanTermSteps} steps</td></tr>
                  </tbody>
                </table>
                <button
                  className="btn primary block"
                  style={{ marginTop: 12 }}
                  disabled={busy || t < chainPending.applyAfter}
                  onClick={() => void apply()}
                >
                  {t < chainPending.applyAfter ? `Apply in ${countdown(chainPending.applyAfter - t)}` : "Apply now"}
                </button>
              </div>
            ) : !liveMode && simPending ? (
              <div className="row" style={{ gap: 22, alignItems: "center", flexWrap: "wrap" }}>
                <CountdownRing applyAfter={simPending.applyAfter} proposedAt={simPending.proposedAt} now={t} />
                <div style={{ flex: 1, minWidth: 180 }}>
                  <table className="ledger">
                    <tbody>
                      <tr><td className="dim">pause_protocol</td><td className="num">{String(simPending.value.paused)}</td></tr>
                      <tr><td className="dim">interest</td><td className="num">{pct(simPending.value.interestBpsPerStep)} / step</td></tr>
                      <tr><td className="dim">max LTV</td><td className="num">{pct(simPending.value.maxLtvBps, 0)}</td></tr>
                      <tr><td className="dim">term</td><td className="num">{simPending.value.loanTermSteps} steps</td></tr>
                    </tbody>
                  </table>
                  <button
                    className="btn primary block"
                    style={{ marginTop: 12 }}
                    disabled={busy || t < simPending.applyAfter}
                    onClick={() => void apply()}
                  >
                    {t < simPending.applyAfter ? `Apply in ${countdown(simPending.applyAfter - t)}` : "Apply now"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="empty" style={{ padding: "26px 10px" }}>
                <div className="serif" style={{ fontSize: 22 }}>
                  {liveMode ? "No on-chain update pending." : "No simulated update pending."}
                </div>
                <div className="dim small" style={{ marginTop: 6 }}>
                  Changes take effect only after an explicit propose → apply pair.
                </div>
              </div>
            )}

            <div className="hairline" />
            <div className="mini-label" style={{ marginBottom: 8 }}>What pause blocks</div>
            <div className="note" style={{ marginBottom: 8 }}>
              Pause blocks new note minting and lending. Repayment, settlement and liquidation still
              require readable Settings and must meet their own checks.
            </div>
            <div className="note">
              Bond coupon claims and redemptions use the separate CIP-113 vault.
            </div>
          </div>
        </Reveal>
      </div>

      <div className="grid cols-2" style={{ alignItems: "start", marginBottom: 20 }}>
        <Reveal>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Change the terms</h2>
              <span className="mini-label">two transactions</span>
            </div>
            <div className="grid cols-3" style={{ gap: 14 }}>
              <div className="field">
                <label>Interest bps</label>
                <input className="input" value={form.interestBpsPerStep} onChange={(e) => setForm({ ...form, interestBpsPerStep: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
              </div>
              <div className="field">
                <label>Max LTV bps</label>
                <input className="input" value={form.maxLtvBps} onChange={(e) => setForm({ ...form, maxLtvBps: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
              </div>
              <div className="field">
                <label>Term steps</label>
                <input className="input" value={form.loanTermSteps} onChange={(e) => setForm({ ...form, loanTermSteps: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
              </div>
            </div>
            <div className="row wrap" style={{ marginTop: 4 }}>
              <button className="btn primary" disabled={busy} onClick={() => void propose(params.paused)}>
                Propose
              </button>
              <button className="btn ghost" disabled={busy} onClick={() => void propose(!params.paused)}>
                Propose {params.paused ? "unpause" : "pause"}
              </button>
            </div>
            <div className="note" style={{ marginTop: 14 }}>
              {liveMode
                ? "Only the configured Settings authority can propose and apply changes. Propose and Apply now each ask your wallet to sign a separate transaction."
                : "Propose, wait for the simulated countdown, then Apply now. Both results are recorded in Simulation."}
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">
                {liveMode ? "Preprod script identities" : "Blueprint example"}
              </h2>
              <span className="mini-label">{liveMode ? "Deployment data" : "Example parameters"}</span>
            </div>
            <div className="stack" style={{ gap: 12 }}>
              <div>
                <div className="mini-label">Loan desk address</div>
                <div className="hash">{liveMode ? live!.session.desk.getDeskScripts().deskAddress : "example instance — live mode shows the parameterised address"}</div>
              </div>
              <div>
                <div className="mini-label">Loan desk hash</div>
                <div className="hash">{liveMode ? live!.session.desk.getDeskScripts().deskHash : DESK_HASH ?? "blueprint not bundled"}</div>
              </div>
              {liveMode ? (
                <>
                  <div>
                    <div className="mini-label">Settings policy</div>
                    <div className="hash">{live!.session.settings.ref.policyId}</div>
                  </div>
                  <div>
                    <div className="mini-label">Settings address</div>
                    <div className="hash">{live!.session.settings.ref.address}</div>
                  </div>
                </>
              ) : (
                <div>
                  <div className="mini-label">Blueprint validators</div>
                  <div className="hash">bondra.loan_desk.spend · .else · bondra.loan_note.mint · .else</div>
                </div>
              )}
            </div>
            <div className="note" style={{ marginTop: 14 }}>
              {liveMode
                ? "These identities are derived from the configured Preprod Settings instance."
                : "This hash is derived from the bundled blueprint using example parameters."}
            </div>
          </div>
        </Reveal>
      </div>

      <Reveal>
        <div className="sheet">
          <div className="sheet-head">
            <h2 className="sheet-title">Desk checks and limits</h2>
            <span className="mini-label">invariants</span>
          </div>
          <div className="grid cols-2" style={{ gap: 0, columnGap: 32 }}>
            {[
              ["One-shot mint", "The note policy consumes a specific seed UTxO on mint."],
              ["Matching burn", "The escrow records the note policy and asset name used to check the burn."],
              ["Repayment", "The borrower signs; principal and accrued interest go to the pool and the full collateral returns."],
              ["Liquidation", "After the deadline, the matching note must be burned. Debt goes to the pool; any surplus goes to the borrower."],
              ["Opening checks", "The desk checks the loan-to-value cap and that debt at maturity does not exceed collateral."],
              ["Separate bond rules", "ContractsLibrary supplies certificate custody, coupon claims and vault redemption."],
            ].map(([title, body], i) => (
              <div key={title} style={{ display: "grid", gridTemplateColumns: "26px 1fr", gap: 10, padding: "12px 0", borderBottom: "1px solid var(--rule-soft)" }}>
                <span className="serif" style={{ fontSize: 15, color: "var(--faint)" }}>{["i", "ii", "iii", "iv", "v", "vi"][i]}</span>
                <div>
                  <div className="serif" style={{ fontSize: 15 }}>{title}</div>
                  <div className="dim small" style={{ marginTop: 2 }}>{body}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Reveal>

      {tx ? (
        <TxModal
          title={tx.simulated ? `${tx.title}` : tx.title}
          state={tx.stage}
          hash={tx.hash}
          error={tx.error}
          statusText={tx.statusText ?? (tx.simulated ? "Recorded in Simulation" : "Submitted · awaiting inclusion")}
          onClose={() => setTx(null)}
          explorerBase={tx.simulated ? undefined : explorerBaseFor(live?.deployment.network)}
        />
      ) : null}
    </>
  );
}

function CountdownRing({ applyAfter, proposedAt, now }: { applyAfter: number; proposedAt: number; now: number }) {
  const reduce = useStill();
  const total = Math.max(1, applyAfter - proposedAt);
  const left = Math.max(0, applyAfter - now);
  const frac = Math.min(1, left / total);
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="gauge" style={{ width: 92, height: 92 }}>
      <svg width="92" height="92" viewBox="0 0 92 92">
        <circle cx="46" cy="46" r={r} fill="none" stroke="var(--rule-soft)" strokeWidth="5" style={{ stroke: "var(--rule-soft)" }} />
        <motion.circle
          cx="46"
          cy="46"
          r={r}
          fill="none"
          stroke={left <= 0 ? "var(--green)" : "var(--verm)"}
          strokeWidth="5"
          strokeDasharray={c}
          animate={{ strokeDashoffset: c - c * (1 - frac) }}
          transition={{ duration: reduce ? 0 : 0.4, ease: "linear" }}
        />
      </svg>
      <div className="gauge-center">
        <div className="v" style={{ fontSize: 16 }}>{left <= 0 ? "ready" : Math.ceil(left / 1000)}</div>
        <div className="k">{left <= 0 ? "to apply" : "seconds"}</div>
      </div>
    </div>
  );
}
