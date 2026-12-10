import { useState } from "react";
import { motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import type { LiveCtx, Tab } from "../App.js";
import { BOND_STEPS, COUPON_PER_STEP, UNIT_PRINCIPAL, demo, type DemoState } from "../lib/demo.js";
import { ada, explorerBaseFor } from "../lib/format.js";
import { Guilloche, Reveal, Seal, Stamp, Tilt } from "../components/Ink.js";
import { TxModal } from "../components/Bits.js";

export default function Deposit({
  live,
  demoState,
  go,
}: {
  live: LiveCtx | null;
  demoState: DemoState;
  go: (t: Tab) => void;
}) {
  const [units, setUnits] = useState(1);
  const [tx, setTx] = useState<{ stage: "building" | "success" | "error"; error?: string; simulated?: boolean } | null>(null);
  const [stamp, setStamp] = useState(0);
  const reduce = useStill();
  const liveMode = live !== null && live.snapshot !== null;

  const cost = units * UNIT_PRINCIPAL;
  const couponsTotal = units * COUPON_PER_STEP * BOND_STEPS;
  const minted = tx?.stage === "success";

  const mint = async () => {
    if (liveMode) {
      setTx({ stage: "error", simulated: false, error: "Live bond minting needs the bond block in deployment.json; use the CLI (`just -f off-chain/Justfile deposit`) for now." });
      return;
    }
    setTx({ stage: "building", simulated: true });
    const res = demo.depositBond(units);
    if (!res.ok) {
      setTx({ stage: "error", error: res.error, simulated: true });
      return;
    }
    setStamp((s) => s + 1);
    setTimeout(() => setTx({ stage: "success", simulated: true }), 520);
  };

  return (
    <>
      <div className="page-head">
        <div className="kicker">Chapter II · issue</div>
        <h1 className="display" style={{ fontSize: "clamp(34px,4vw,52px)" }}>
          Subscribe to the <em>four-step</em> bond.
        </h1>
        <p className="lede">
          Each unit locks its principal in the vault and mints a bearer certificate at your stake
          credential. Claim a coupon per step, redeem it at the vault, or sell the certificate — the
          rest of the bond travels with it.
        </p>
      </div>

      <div className="grid cols-2" style={{ alignItems: "start" }}>
        {/* order ticket */}
        <Reveal>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Order ticket</h2>
              <span className="mini-label">{liveMode ? "live" : "simulated"}</span>
            </div>

            <div className="field">
              <label>Units of BOND-4</label>
              <div className="stepper">
                <button onClick={() => setUnits((u) => Math.max(1, u - 1))} aria-label="fewer units">−</button>
                <input
                  className="input"
                  value={units}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, "")) || 1;
                    setUnits(Math.min(10, Math.max(1, n)));
                  }}
                  aria-label="units"
                />
                <button onClick={() => setUnits((u) => Math.min(10, u + 1))} aria-label="more units">+</button>
              </div>
            </div>

            <table className="ledger" style={{ marginBottom: 6 }}>
              <tbody>
                <tr><td className="dim">Principal to lock</td><td className="num">{ada(cost)} ADA</td></tr>
                <tr><td className="dim">Coupons · {BOND_STEPS} × {ada(COUPON_PER_STEP)} ADA</td><td className="num green">+{ada(couponsTotal)} ADA</td></tr>
                <tr><td className="dim">Principal coupon at maturity</td><td className="num">{ada(cost)} ADA</td></tr>
                <tr><td className="dim">Total returned</td><td className="num" style={{ fontWeight: 600 }}>{ada(cost + couponsTotal)} ADA</td></tr>
              </tbody>
            </table>

            <motion.button
              className="btn primary block"
              style={{ marginTop: 16 }}
              onClick={mint}
              disabled={tx?.stage === "building"}
              whileTap={reduce ? undefined : { scale: 0.985 }}
            >
              {tx?.stage === "building" ? "Pressing the certificate…" : `Mint ${units} certificate${units > 1 ? "s" : ""} · ${ada(cost)} ADA`}
            </motion.button>

            <div className="note" style={{ marginTop: 14 }}>
              Demo cadence: one step every 15 s so the whole life of the bond is watchable. Production
              vaults bake contractual intervals — the coupon policy enforces them either way.
            </div>

            <div className="hairline" />
            <div className="stack" style={{ gap: 10 }}>
              <div className="spread">
                <span className="mini-label">holder</span>
                <span className="num" style={{ fontSize: 11 }}>your stake credential</span>
              </div>
              <div className="spread">
                <span className="mini-label">certificate standard</span>
                <span className="num" style={{ fontSize: 11 }}>CIP-113 · programmable logic base</span>
              </div>
              <div className="spread">
                <span className="mini-label">redemption</span>
                <span className="num" style={{ fontSize: 11 }}>burn-to-pay at the vault</span>
              </div>
            </div>
          </div>
        </Reveal>

        {/* certificate */}
        <div style={{ position: "relative" }}>
          <Guilloche
            size={520}
            className="guilloche"
            style={{ left: "50%", top: "42%", transform: "translate(-50%,-50%)", zIndex: 0 }}
            opacity={0.12}
            spin
          />
          <Tilt max={6} style={{ position: "relative", zIndex: 1 }}>
            <div className="cert">
              <div className="cert-inner" style={{ padding: "30px 30px 24px" }}>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <div>
                    <div className="mini-label">Bondra issuing house</div>
                    <div className="cert-title" style={{ marginTop: 8 }}>
                      BOND–4
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="mini-label">step</div>
                    <div className="serif" style={{ fontSize: 34, lineHeight: 1 }}>0</div>
                  </div>
                </div>

                <div className="cert-rule" />
                <div className="cert-rule fine" />

                <div className="cert-fields">
                  <div className="cert-field">
                    <div className="mini-label">units</div>
                    <div className="v">{units} × {ada(UNIT_PRINCIPAL)} ADA</div>
                  </div>
                  <div className="cert-field">
                    <div className="mini-label">coupon</div>
                    <div className="v">+{ada(COUPON_PER_STEP)} / step</div>
                  </div>
                  <div className="cert-field">
                    <div className="mini-label">maturity</div>
                    <div className="v">{BOND_STEPS} steps</div>
                  </div>
                </div>

                <div className="stub-row">
                  {Array.from({ length: BOND_STEPS }).map((_, i) => (
                    <div className="stub" key={i}>
                      {i > 0 ? <span className="seam" /> : null}
                      <div className="k">COUPON {i + 1}</div>
                      <div className="v">+{ada(COUPON_PER_STEP)}</div>
                    </div>
                  ))}
                  <div className="stub matured">
                    <span className="seam" />
                    <div className="k">PRINCIPAL</div>
                    <div className="v">{ada(UNIT_PRINCIPAL)}</div>
                  </div>
                </div>

                <div className="spread" style={{ marginTop: 20, alignItems: "flex-end" }}>
                  <div>
                    <div className="mini-label">holder</div>
                    <div className="num" style={{ fontSize: 11, marginTop: 2 }}>your stake credential</div>
                    <div className="mini-label" style={{ marginTop: 12 }}>total returned</div>
                    <div className="serif" style={{ fontSize: 24, lineHeight: 1.1 }}>{ada(cost + couponsTotal)} ADA</div>
                  </div>
                  <Seal size={78} />
                </div>

                {minted ? (
                  <div style={{ position: "absolute", top: 96, right: 28 }}>
                    <Stamp stamp={stamp}>
                      <div
                        style={{
                          padding: "8px 14px",
                          border: "2px solid var(--verm)",
                          color: "var(--verm)",
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: "0.22em",
                          background: "rgba(245,244,234,0.6)",
                        }}
                      >
                        ISSUED
                      </div>
                    </Stamp>
                  </div>
                ) : null}
              </div>
            </div>
          </Tilt>
        </div>
      </div>

      <Reveal delay={0.1}>
        <div className="grid cols-3" style={{ marginTop: 20 }}>
          <div className="sheet thin">
            <div className="mini-label">The certificate is the claim</div>
            <div className="dim small" style={{ marginTop: 6 }}>
              A CIP-113 asset at the holder's stake credential. Transfer it and the future coupons go
              with it.
            </div>
          </div>
          <div className="sheet thin">
            <div className="mini-label">Coupons are bearer</div>
            <div className="dim small" style={{ marginTop: 6 }}>
              Each coupon's asset name is its redemption value in lovelace. Burning it at the vault
              pays exactly that.
            </div>
          </div>
          <div className="sheet thin">
            <div className="mini-label">Principal at maturity</div>
            <div className="dim small" style={{ marginTop: 6 }}>
              The certificate retires into a principal-only coupon. No separate redemption queue, no
              keeper.
            </div>
          </div>
        </div>
      </Reveal>

      {tx ? (
        <TxModal
          title={tx.simulated ? "Certificate minted (simulated)" : "Minting certificate"}
          state={tx.stage}
          error={tx.error}
          note={
            tx.stage === "success"
              ? "Next coupon falls due in 15 s. It appears as Claim on the certificate — no tab hunting."
              : undefined
          }
          statusText={tx.simulated ? "Recorded in Simulation" : "Submitted · awaiting inclusion"}
          onClose={() => setTx(null)}
          primary={
            tx.stage === "success"
              ? {
                  label: "View certificate",
                  onClick: () => {
                    setTx(null);
                    go("bonds");
                  },
                }
              : undefined
          }
          explorerBase={tx.simulated ? undefined : explorerBaseFor(live?.deployment.network)}
        />
      ) : null}
    </>
  );
}
