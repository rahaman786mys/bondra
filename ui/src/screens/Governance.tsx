import { useState } from "react";
import { motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import { applyParamsToScript, resolveScriptHash } from "@meshsdk/core";
import { getBundledValidators } from "bondra-off-chain";
import type { LiveCtx } from "../App.js";
import { demo, useNow, type DemoState } from "../lib/demo.js";
import { countdown, pct } from "../lib/format.js";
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
  const params = liveMode ? live!.snapshot!.settings : demoState.params;
  const pending = demoState.pending;
  const [stamp, setStamp] = useState(0);

  const [form, setForm] = useState({
    interestBpsPerStep: demoState.params.interestBpsPerStep,
    maxLtvBps: demoState.params.maxLtvBps,
    loanTermSteps: demoState.params.loanTermSteps,
  });
  const [tx, setTx] = useState<{ title: string; stage: "building" | "success" | "error"; hash?: string; error?: string; simulated?: boolean } | null>(null);

  const propose = (paused: boolean) => {
    if (liveMode) {
      setTx({ title: "Update settings", stage: "building", simulated: false });
      live!.session
        .setSettings({ paused, ...form })
        .then(({ applyTx }) => {
          setStamp((s) => s + 1);
          setTx({ title: "Update settings", stage: "success", hash: applyTx, simulated: false });
        })
        .catch((e) => setTx({ title: "Update settings", stage: "error", error: e instanceof Error ? e.message : String(e), simulated: false }))
        .finally(() => void live?.refresh());
      return;
    }
    demo.proposeParams({ paused, ...form });
    setTx({ title: "Propose (simulated)", stage: "success", simulated: true });
  };

  const apply = () => {
    const res = demo.applyParams();
    if (res.ok) setStamp((s) => s + 1);
    setTx(res.ok ? { title: "Apply (simulated)", stage: "success", simulated: true } : { title: "Apply", stage: "error", error: res.error, simulated: true });
  };

  return (
    <>
      <div className="page-head">
        <div className="kicker">Chapter V · governance & transparency</div>
        <h1 className="display" style={{ fontSize: "clamp(34px,4vw,52px)" }}>
          The <em>rulebook</em>, in plain ink.
        </h1>
        <p className="lede">
          The desk holds no admin key. It reads pause state, interest, LTV and term from a
          contracts-library Settings reference input on every spend; changing them takes a propose,
          a delay, then an apply — two transactions, both visible.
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
              <h2 className="sheet-title">Pending proposal</h2>
              <span className="mini-label">{liveMode ? "live" : "simulated"}</span>
            </div>

            {pending ? (
              <div className="row" style={{ gap: 22, alignItems: "center", flexWrap: "wrap" }}>
                <CountdownRing applyAfter={pending.applyAfter} proposedAt={pending.proposedAt} now={t} />
                <div style={{ flex: 1, minWidth: 180 }}>
                  <table className="ledger">
                    <tbody>
                      <tr><td className="dim">pause_protocol</td><td className="num">{String(pending.value.paused)}</td></tr>
                      <tr><td className="dim">interest</td><td className="num">{pct(pending.value.interestBpsPerStep)} / step</td></tr>
                      <tr><td className="dim">max LTV</td><td className="num">{pct(pending.value.maxLtvBps, 0)}</td></tr>
                      <tr><td className="dim">term</td><td className="num">{pending.value.loanTermSteps} steps</td></tr>
                    </tbody>
                  </table>
                  <button
                    className="btn primary block"
                    style={{ marginTop: 12 }}
                    disabled={t < pending.applyAfter}
                    onClick={apply}
                  >
                    {t < pending.applyAfter ? `Apply in ${countdown(pending.applyAfter - t)}` : "Apply now"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="empty" style={{ padding: "26px 10px" }}>
                <div className="serif" style={{ fontSize: 22 }}>Nothing on the table</div>
                <div className="dim small" style={{ marginTop: 6 }}>
                  Changes take effect only after an explicit propose → apply pair.
                </div>
              </div>
            )}

            <div className="hairline" />
            <div className="mini-label" style={{ marginBottom: 8 }}>What the pause does</div>
            <div className="note" style={{ marginBottom: 8 }}>
              <b>Stops new risk:</b> lending (<span className="mono">Lend</span>) and settlement
              (<span className="mono">Settle</span>, <span className="mono">Repay</span>) are gated.
            </div>
            <div className="note">
              <b>Never traps the vault:</b> bond coupons and redemptions live in the CIP-113 vault, a
              separate script the pause does not touch.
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
              <button className="btn primary" onClick={() => propose(params.paused)}>Propose update</button>
              <button className="btn ghost" onClick={() => propose(!params.paused)}>
                Propose {params.paused ? "unpause" : "pause"}
              </button>
            </div>
            <div className="note" style={{ marginTop: 14 }}>
              On a live deployment the UI proposes, waits out the delay against the chain's own clock,
              then applies — a single click that produces two transactions.
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">On-chain identities</h2>
              <span className="mini-label">public data</span>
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
              The hash above in demo mode is computed from the bundled blueprint with example
              parameters — real code, example instance.
            </div>
          </div>
        </Reveal>
      </div>

      <Reveal>
        <div className="sheet">
          <div className="sheet-head">
            <h2 className="sheet-title">What the validators guarantee</h2>
            <span className="mini-label">invariants</span>
          </div>
          <div className="grid cols-2" style={{ gap: 0, columnGap: 32 }}>
            {[
              ["One note per loan", "Opening spends the borrower's seed UTxO, so a note can never be minted twice for the same position."],
              ["Burn exactly once", "Escrow value leaves only in a transaction that burns the note by exactly −1."],
              ["Debt paid in full", "The pool's gain on a close equals principal plus linear interest — no partial settlement."],
              ["Collateral only to its owner", "Repay needs the borrower's signature; liquidation is open after the deadline."],
              ["LTV bound at open", "principal × 10 000 ≤ collateral × max LTV is checked by the note and the pool."],
              ["Bond invariants inherited", "Certificate custody, one claim per step, burn-to-pay exactness and graduation integrity (library I1–I10)."],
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
          onClose={() => setTx(null)}
          explorerBase={live?.deployment.network === "mainnet" ? "https://cardanoscan.io/transaction/" : "https://preview.cardanoscan.io/transaction/"}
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
