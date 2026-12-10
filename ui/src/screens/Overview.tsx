import { motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import type { LiveCtx, Tab } from "../App.js";
import { BOND_STEPS, COUPON_PER_STEP, UNIT_PRINCIPAL, maturityOf, useNow, type DemoState } from "../lib/demo.js";
import { ada, countdown, pct, shortHash } from "../lib/format.js";
import { AnimatedNumber, Flouroosh, Guilloche, Reveal, Seal } from "../components/Ink.js";

export default function Overview({
  go,
  live,
  demoState,
}: {
  go: (t: Tab) => void;
  live: LiveCtx | null;
  demoState: DemoState;
}) {
  const t = useNow();
  const reduce = useStill();
  const liveMode = live !== null && live.snapshot !== null;

  const pool = liveMode ? Number(live!.snapshot!.pool) : demoState.pool;
  const params = liveMode ? live!.snapshot!.settings : demoState.params;
  const openLoans = liveMode ? [] : demoState.loans.filter((l) => !l.repaidAt && !l.liquidatedAt);
  const activeBonds = liveMode ? [] : demoState.bonds.filter((b) => !b.principalRedeemed);
  const principalOutstanding = liveMode
    ? live!.snapshot!.escrows.reduce((a, e) => a + Number(e.datum.principal), 0)
    : activeBonds.length * UNIT_PRINCIPAL + openLoans.reduce((a, l) => a + l.principal, 0);
  const tvl = liveMode ? pool : pool + demoState.bondVault;
  const paused = liveMode ? live!.snapshot!.settings.paused : demoState.params.paused;
  const couponTotal = COUPON_PER_STEP * BOND_STEPS;
  const termYieldBps = Math.round((couponTotal / UNIT_PRINCIPAL) * 10_000);
  const liveInterval = live?.session.deployment.interval ?? 10_000;
  const nextMaturity = liveMode
    ? live!.snapshot!.escrows.length > 0
      ? Math.max(
          0,
          Math.min(
            ...live!.snapshot!.escrows.map(
              (e) => e.datum.openedAt + e.datum.termSteps * liveInterval,
            ),
          ) - t,
        )
      : 0
    : activeBonds.length > 0
      ? Math.max(0, maturityOf(activeBonds[0]!, demoState.stepMs) - t)
      : 0;

  return (
    <>
      {/* ————— hero ————— */}
      <section className="hero" style={{ marginBottom: 34 }}>
        <div style={{ position: "relative" }}>
          <div className="kicker">Bondra · fixed-term credit on Cardano</div>
          <motion.h1
            className="display"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.22, 0.7, 0.2, 1] }}
          >
            A bond is a promise
            <br />
            you can <em>hold</em>, and <span className="ink-blue">sell</span>.
          </motion.h1>
          <Flouroosh width={220} />

          {/* the offer, before the ornament: terms + one action */}
          <motion.div
            className="offer"
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.5 }}
          >
            <div className="offer-copy">
              <div className="mini-label">One certificate</div>
              <div className="offer-terms">
                {(UNIT_PRINCIPAL / 1e6).toFixed(0)} ADA principal · four {(COUPON_PER_STEP / 1e6).toFixed(2)} ADA coupons
              </div>
              <div className="faint tiny">
                Coupons prefunded by the sponsor · the certificate is transferable at any step
              </div>
            </div>
            <button className="btn primary offer-cta" onClick={() => go("deposit")}>
              Issue a demo bond
            </button>
          </motion.div>

          <motion.p
            className="lede"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.25, duration: 0.6 }}
          >
            Bondra issues transferable fixed-term certificates with a prefunded coupon schedule, and
            runs a separate loan desk against overcollateralised escrows. The terms are engraved in
            the script, not in a promise — whoever holds the certificate owns what is left of it.
          </motion.p>
          <div className="sheet thin" style={{ marginTop: 20, display: "flex", gap: 18, flexWrap: "wrap" }}>
            {[
              ["1", "Lock 100 ADA", "mint a bearer certificate at step 0"],
              ["2", "Claim & tear coupons", "2.50 ADA per step, burn to be paid"],
              ["3", "Transfer or graduate", "102.50 and 100 ADA keep moving with it"],
            ].map(([n, t, b]) => (
              <div key={n} style={{ display: "flex", gap: 9, alignItems: "baseline" }}>
                <span className="serif" style={{ fontSize: 18, color: "var(--verm)" }}>{n}</span>
                <div>
                  <div style={{ fontSize: 12 }}>{t}</div>
                  <div className="faint tiny">{b}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="row wrap" style={{ marginTop: 18 }}>
            <button className="btn ghost" onClick={() => go("loans")}>
              Open the loan docket
            </button>
            <span className="faint tiny">A separate product: ADA against overcollateralised escrows.</span>
          </div>
        </div>

        {/* specimen certificate */}
        <div className="hero-aside">
          <Guilloche
            size={360}
            className="guilloche"
            style={{ right: -90, top: -70, position: "absolute", zIndex: 0 }}
            opacity={0.16}
            spin
          />
          <motion.div
            initial={reduce ? false : { opacity: 0, x: 26, rotate: 1.5 }}
            animate={{ opacity: 1, x: 0, rotate: 0 }}
            transition={{ delay: 0.2, duration: 0.65, ease: [0.22, 0.7, 0.2, 1] }}
            style={{ position: "relative", zIndex: 1 }}
          >
            <div className="cert" style={{ padding: 0 }}>
              <div className="cert-inner">
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <span className="mini-label">Specimen · BOND-4</span>
                  <span className="chip cobalt">cip-113</span>
                </div>
                <div className="cert-title" style={{ marginTop: 10 }}>
                  100 ADA <span style={{ fontStyle: "italic", color: "var(--verm)" }}>bearer</span>
                </div>
                <div className="cert-rule" />
                <div className="cert-rule fine" />
                <div className="cert-fields">
                  <div className="cert-field">
                    <div className="mini-label">Coupon</div>
                    <div className="v">{ada(COUPON_PER_STEP)} × {BOND_STEPS}</div>
                  </div>
                  <div className="cert-field">
                    <div className="mini-label">Maturity</div>
                    <div className="v">{BOND_STEPS} steps</div>
                  </div>
                  <div className="cert-field">
                    <div className="mini-label">Step</div>
                    <div className="v">0 / {BOND_STEPS}</div>
                  </div>
                </div>
                <div className="stub-row">
                  {Array.from({ length: BOND_STEPS }).map((_, i) => (
                    <div className="stub" key={i}>
                      {i > 0 ? <span className="seam" /> : null}
                      <div className="k">STEP {i + 1}</div>
                      <div className="v">+{ada(COUPON_PER_STEP)}</div>
                    </div>
                  ))}
                </div>
                <div className="spread" style={{ marginTop: 16, alignItems: "center" }}>
                  <div>
                    <div className="mini-label">Principal at maturity</div>
                    <div className="num" style={{ fontSize: 13 }}>{ada(UNIT_PRINCIPAL)} ADA</div>
                  </div>
                  <Seal size={64} />
                </div>
              </div>
            </div>

            <div className="docket" style={{ marginTop: 12 }}>
              <div className="docket-row"><span>Issue</span><b>BOND-4 / ADA</b></div>
              <div className="docket-row"><span>Coupon</span><b>{ada(COUPON_PER_STEP)} ADA per step</b></div>
              <div className="docket-row"><span>Term yield</span><b className="green">{pct(termYieldBps, 1)}</b></div>
              <div className="docket-row"><span>Status</span><b className={paused ? "verm" : "green"}>{paused ? "PAUSED" : "OPEN"}</b></div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ————— ticker (simulation only: no mixed totals on Preprod) ————— */}
      {!liveMode ? (
        <div className="ticker" aria-hidden="true">
          <div className="ticker-track">
            {[0, 1].map((k) => (
              <div key={k} style={{ display: "flex" }}>
                <span className="ticker-item">protocol value <b>{ada(tvl, 0)} ADA</b></span>
                <span className="ticker-item">pool <b>{ada(pool, 0)} ADA</b></span>
                <span className="ticker-item">principal outstanding <b>{ada(principalOutstanding, 0)} ADA</b></span>
                <span className="ticker-item">coupon <b>{ada(COUPON_PER_STEP)} ADA / step</b></span>
                <span className="ticker-item">term yield <b className="up">{pct(termYieldBps, 1)}</b></span>
                <span className="ticker-item">certificates <b>{activeBonds.length}</b></span>
                <span className="ticker-item">settings <b>{pct(params.interestBpsPerStep)} / step</b></span>
                <span className="ticker-item">next maturity <b>{nextMaturity ? countdown(nextMaturity) : "—"}</b></span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* ————— figures ————— */}
      <Reveal>
        <div className="grid cols-4" style={{ marginBottom: 20 }}>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Protocol value</span>
              <span className="figure-value">
                <AnimatedNumber value={tvl / 1e6} format={(n) => Math.round(n).toLocaleString("en-US")} />
                <span className="unit">ADA</span>
              </span>
              <span className="figure-sub">vault + lending pool</span>
            </div>
          </div>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Pool available</span>
              <span className="figure-value">
                <AnimatedNumber value={pool / 1e6} format={(n) => Math.round(n).toLocaleString("en-US")} />
                <span className="unit">ADA</span>
              </span>
              <span className="figure-sub">{openLoans.length} loan{openLoans.length === 1 ? "" : "s"} against collateral</span>
            </div>
          </div>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Certificates</span>
              {liveMode ? (
                <span className="figure-value">—<span className="unit">not read</span></span>
              ) : (
                <span className="figure-value">
                  <AnimatedNumber value={activeBonds.length} />
                  <span className="unit">in circulation</span>
                </span>
              )}
              <span className="figure-sub">
                {liveMode ? "bond reads are not enabled in this build" : `${ada(principalOutstanding, 0)} ADA principal`}
              </span>
            </div>
          </div>
          <div className="sheet">
            <div className="figure">
              <span className="figure-label">Term yield</span>
              {liveMode ? (
                <span className="figure-value">—<span className="unit">simulation only</span></span>
              ) : (
                <span className="figure-value">
                  <AnimatedNumber value={termYieldBps / 100} format={(n) => n.toFixed(1)} />
                  <span className="unit">% / term</span>
                </span>
              )}
              <span className="figure-sub">
                {liveMode ? "certificate terms are simulated" : `${BOND_STEPS} steps · ${ada(COUPON_PER_STEP)} ADA each`}
              </span>
            </div>
          </div>
        </div>
      </Reveal>

      {/* ————— instrument + rationale ————— */}
      <div className="grid cols-2" style={{ marginBottom: 20 }}>
        <Reveal>
          <div className="sheet" style={{ height: "100%" }}>
            <div className="sheet-head">
              <h2 className="sheet-title">The instrument</h2>
              <span className="mini-label">BOND-4 · specimen</span>
            </div>
            <ol className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 0 }}>
              {[
                ["I", "Deposit", "One unit of ADA enters the vault; a certificate is minted at your stake credential, step 0."],
                ["II", "Claim", "When a step falls due, the certificate advances and mints a coupon whose asset name is its value."],
                ["III", "Redeem", "Burn the coupon at the vault; it pays exactly its name. Double redemption is impossible."],
                ["IV", "Mature", "At maturity the certificate retires into a principal coupon."],
              ].map(([n, title, body]) => (
                <li key={n} style={{ display: "grid", gridTemplateColumns: "34px 1fr", gap: 12, padding: "12px 0", borderBottom: "1px solid var(--rule-soft)" }}>
                  <span className="serif" style={{ fontSize: 18, color: "var(--faint)" }}>{n}</span>
                  <div>
                    <div style={{ fontFamily: "var(--serif)", fontSize: 16 }}>{title}</div>
                    <div className="dim small" style={{ marginTop: 2 }}>{body}</div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="spread" style={{ marginTop: 16 }}>
              <span className="mini-label">total returned at maturity</span>
              <span className="num" style={{ fontSize: 15, fontWeight: 600 }}>
                {ada(UNIT_PRINCIPAL + couponTotal)} ADA <span className="faint" style={{ fontSize: 11 }}>/ unit</span>
              </span>
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="sheet" style={{ height: "100%" }}>
            <div className="sheet-head">
              <h2 className="sheet-title">Why it is different</h2>
              <span className="mini-label">three notes</span>
            </div>
            <div className="note" style={{ marginBottom: 14 }}>
              <strong style={{ fontFamily: "var(--serif)", fontSize: 15 }}>Bearer, not recorded.</strong>{" "}
              The certificate lives at the CIP-113 programmable logic base, holder-staked. Selling it
              moves the remaining coupons and the principal claim with it — no registry to update.
            </div>
            <div className="note" style={{ marginBottom: 14 }}>
              <strong style={{ fontFamily: "var(--serif)", fontSize: 15 }}>No oracle, no keeper.</strong>{" "}
              Coupon amounts are baked at deploy time and read from asset names. Interest is linear
              from Settings. There is nothing to manipulate and nothing to wake up.
            </div>
            <div className="note">
              <strong style={{ fontFamily: "var(--serif)", fontSize: 15 }}>Composed, not forked.</strong>{" "}
              The bond is IOG's contracts-library event-triggered asset; Bondra adds the loan desk,
              the builders and this app.
            </div>
            <div className="spread" style={{ marginTop: 18, paddingTop: 12, borderTop: "1px solid var(--rule)" }}>
              <span className="mini-label">desk address</span>
              <span className="hash">{liveMode ? shortHash(live!.session.desk.getDeskScripts().deskHash, 12, 8) : "example instance · see governance"}</span>
            </div>
          </div>
        </Reveal>
      </div>

      <div className="grid cols-2">
        <Reveal>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Recently entered</h2>
              <span className="mini-label">{liveMode ? "live reads" : "simulated ledger"}</span>
            </div>
            <div>
              {(liveMode ? liveActivity(live!) : demoState.txs).slice(0, 6).map((tx) => (
                <div className="feed-row" key={tx.id}>
                  <span className="feed-tag">{tx.kind}</span>
                  <span className="dim">{tx.detail}</span>
                  <span className="feed-time">
                    {"at" in tx ? `${countdown(Math.max(0, Date.now() - tx.at))} ago` : "now"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="sheet">
            <div className="sheet-head">
              <h2 className="sheet-title">Desk condition</h2>
              <span className="mini-label">{paused ? "circuit breaker" : "open for business"}</span>
            </div>
            <table className="ledger">
              <tbody>
                <tr><td className="dim">Interest per step</td><td className="num">{pct(params.interestBpsPerStep)}</td></tr>
                <tr><td className="dim">Maximum LTV at open</td><td className="num">{pct(params.maxLtvBps, 0)}</td></tr>
                <tr><td className="dim">Loan term</td><td className="num">{params.loanTermSteps} steps</td></tr>
                <tr><td className="dim">Next maturity</td><td className="num">{nextMaturity ? countdown(nextMaturity) : "—"}</td></tr>
                <tr><td className="dim">Settlement asset</td><td className="num">ADA only</td></tr>
              </tbody>
            </table>
            <div className="note" style={{ marginTop: 14 }}>
              Risk parameters come from a contracts-library Settings reference input read on every
              spend; changing them takes a propose → apply pair with a delay.
            </div>
          </div>
        </Reveal>
      </div>
    </>
  );
}

function liveActivity(live: LiveCtx): { id: string; kind: string; detail: string; at: number }[] {
  const s = live.snapshot;
  if (!s) return [];
  return [
    { id: "pool", kind: "Pool", detail: `${ada(s.pool)} ADA available for borrowing`, at: Date.now() },
    ...s.escrows.map((e) => ({
      id: e.utxo.txHash + e.utxo.outputIndex,
      kind: "Escrow",
      detail: `${ada(e.datum.principal)} ADA borrowed · ${ada(e.datum.collateral)} ADA collateral`,
      at: e.datum.openedAt,
    })),
  ];
}
