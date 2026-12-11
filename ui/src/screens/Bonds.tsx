import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useStill } from "../components/Ink.js";
import type { DemoState, DemoBond } from "../lib/demo.js";
import { BOND_STEPS, demo, dueStep, maturityOf, useNow } from "../lib/demo.js";
import { ada, countdown, dateTime } from "../lib/format.js";
import { Reveal, Seal, Stamp } from "../components/Ink.js";
import { TxModal } from "../components/Bits.js";
import type { Tab } from "../App.js";
import { focusHeading } from "../lib/dialog.js";

export default function Bonds({
  demoState,
  go,
}: {
  demoState: DemoState;
  go: (t: Tab) => void;
}) {
  const t = useNow();
  const [tx, setTx] = useState<{ title: string; stage: "building" | "success" | "error"; error?: string } | null>(null);
  const [stamp, setStamp] = useState(0);

  const source = demoState.bonds;
  const mine = source
    .filter((b) => b.holder === demoState.persona && !b.principalRedeemed)
    .sort((a, b) => b.startedAt - a.startedAt);
  const others = source.filter((b) => b.holder !== demoState.persona);
  const [justTransferred, setJustTransferred] = useState<string | null>(null);
  const pageHead = useRef<HTMLDivElement>(null);
  const focusBuyer = useRef(false);

  const viewBuyer = () => {
    focusBuyer.current = true;
    demo.setPersona("buyer");
    setJustTransferred(null);
    setTx(null);
  };

  useLayoutEffect(() => {
    if (demoState.persona === "buyer" && focusBuyer.current) {
      focusBuyer.current = false;
      focusHeading(pageHead.current);
    }
  }, [demoState.persona]);

  const run = (title: string, fn: () => { ok: boolean; error?: string }, onSuccess?: () => void) => {
    setTx({ title, stage: "building" });
    setTimeout(() => {
      const res = fn();
      if (res.ok) setStamp((s) => s + 1);
      setTx(res.ok ? { title, stage: "success" } : { title, stage: "error", error: res.error });
      if (res.ok) onSuccess?.();
    }, 520);
  };

  return (
    <>
      <div className="page-head" ref={pageHead}>
        <div className="kicker">Chapter III · portfolio</div>
        <h1 className="display" style={{ fontSize: "clamp(34px,4vw,52px)" }}>
          Your <em>certificates</em>.
        </h1>
        <p className="lede">
          In Simulation, claim a coupon when it is due, then redeem it to collect its ADA. Transfer
          the certificate to pass on the remaining coupon rights and the principal claim.
        </p>
      </div>

      {justTransferred && demoState.persona === "you" ? (
        <div className="note transfer-note" style={{ marginBottom: 18 }}>
          <strong>Certificate handed over.</strong> The remaining coupons and the principal claim
          travelled with it.
          <button
            className="btn primary small"
            style={{ marginLeft: 10 }}
            onClick={viewBuyer}
          >
            View as Buyer
          </button>
        </div>
      ) : null}

      {mine.length === 0 ? (
        <Reveal>
          <div className="sheet">
            <div className="empty">
              <div className="empty-title">No certificates in your name</div>
              <div className="dim" style={{ maxWidth: 440, margin: "0 auto" }}>
                Issue the first BOND-4 and the coupon clock starts.
              </div>
              <button className="btn primary" style={{ marginTop: 20 }} onClick={() => go("deposit")}>
                Issue a bond
              </button>
            </div>
          </div>
        </Reveal>
      ) : (
        <div className="stack" style={{ gap: 22 }}>
          {mine.map((b) => (
            <BondSheet
              key={b.id}
              bond={b}
              stepMs={demoState.stepMs}
              t={t}
              stamp={stamp}
              onClaim={() => run("Claim coupon", () => demo.claimNext(b.id))}
              onRedeem={() => run("Redeem coupons", () => demo.redeemCoupons(b.id))}
              onGraduate={() => run("Graduate certificate", () => demo.graduate(b.id))}
              onRedeemPrincipal={() => run("Redeem principal", () => demo.redeemPrincipal(b.id))}
              onTransfer={() => {
                // Capture the recipient at click time: run() executes after the
                // stamp animation, by which point the persona may have changed.
                const to = demoState.persona === "you" ? "buyer" : "you";
                run(
                  "Transfer certificate",
                  () => demo.transfer(b.id, to),
                  () => {
                    if (to === "buyer") setJustTransferred(b.id);
                  },
                );
              }}
              onBurnStep={(step) => run("Redeem coupon", () => demo.redeemStep(b.id, step))}
              toLabel={demoState.persona === "you" ? "demo buyer" : "the holder"}
            />
          ))}
        </div>
      )}

      {others.length > 0 ? (
        <Reveal delay={0.1}>
          <div style={{ marginTop: 28 }}>
            <div className="spread" style={{ marginBottom: 12 }}>
              <span className="mini-label">Certificates in other hands</span>
              <span className="mini-label">{others.length} outstanding</span>
            </div>
            <div className="grid cols-2">
              {others.slice(0, 4).map((b) => {
                const due = Math.min(b.claimed, BOND_STEPS);
                return (
                  <div className="sheet thin" key={b.id} style={{ position: "relative", overflow: "hidden" }}>
                    <div className="spread">
                      <span className="num" style={{ fontSize: 11 }}>{b.id.toUpperCase()}</span>
                      <span className="chip plain">{b.ownerLabel ?? "bearer"}</span>
                    </div>
                    <div className="serif" style={{ fontSize: 22, marginTop: 8 }}>{ada(b.principal)} ADA</div>
                    <div className="row" style={{ marginTop: 10, gap: 10 }}>
                      <div className="meter" style={{ flex: 1 }}>
                        <motion.i
                          initial={{ width: 0 }}
                          animate={{ width: `${(due / BOND_STEPS) * 100}%` }}
                          transition={{ duration: 0.8, ease: "easeOut" }}
                        />
                      </div>
                      <span className="num tiny faint">step {due}/{BOND_STEPS}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="note" style={{ marginTop: 12 }}>
              After you hand a certificate over, switch to the <b>Buyer</b> persona in the masthead and
              claim the remaining coupons from their side.
            </div>
          </div>
        </Reveal>
      ) : null}

      {tx ? (
        <TxModal
          title={`${tx.title} (simulated)`}
          state={tx.stage}
          error={tx.error}
          statusText="Recorded in Simulation"
          note={
            tx.stage === "success" && tx.title === "Transfer certificate"
              ? "The unclaimed coupons and the right to principal at maturity moved with the certificate."
              : undefined
          }
          onClose={() => setTx(null)}
          primary={
            tx.stage === "success" && tx.title === "Transfer certificate" && demoState.persona === "you"
              ? {
                  label: "View as Buyer",
                  onClick: viewBuyer,
                }
              : undefined
          }
        />
      ) : null}
    </>
  );
}

function BondSheet({
  bond,
  stepMs,
  t,
  stamp,
  toLabel,
  onClaim,
  onRedeem,
  onGraduate,
  onRedeemPrincipal,
  onTransfer,
  onBurnStep,
}: {
  bond: DemoBond;
  stepMs: number;
  t: number;
  stamp: number;
  toLabel: string;
  onClaim: () => void;
  onRedeem: () => void;
  onGraduate: () => void;
  onRedeemPrincipal: () => void;
  onTransfer: () => void;
  onBurnStep: (step: number) => void;
}) {
  const reduce = useStill();
  const due = dueStep(bond, stepMs, t);
  const maturity = maturityOf(bond, stepMs);
  const matured = t >= maturity;
  const heldValue = bond.held.reduce((a, c) => a + c.amount, 0);
  const unclaimedValue = bond.coupons.slice(bond.claimed).reduce((total, amount) => total + amount, 0);
  const nextDue = bond.claimed < BOND_STEPS && !bond.graduated ? bond.startedAt + (bond.claimed + 1) * stepMs : null;
  const status = bond.graduated ? "matured" : matured ? "at maturity" : "accruing";

  return (
    <Reveal>
      <div className="sheet" style={{ paddingBottom: 18 }}>
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title" style={{ fontSize: 26 }}>
              {ada(bond.principal)} ADA <span className="dim" style={{ fontSize: 14, fontFamily: "var(--sans)" }}>principal</span>
            </h2>
            <div className="mini-label" style={{ marginTop: 4 }}>
              {bond.id.toUpperCase()} · CIP-113 CERTIFICATE · {bond.claimed}/{BOND_STEPS} STEPS CLAIMED
            </div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {nextDue && !matured ? (
              <span className="chip plain">next in {countdown(nextDue - t)}</span>
            ) : null}
            <span className={`chip ${bond.graduated ? "cobalt" : matured ? "green" : "plain"}`}>{status}</span>
          </div>
        </div>

        {!bond.graduated ? (
          <dl className="bond-claims">
            <div className="bond-claims-total">
              <dt>Remaining certificate claims</dt>
              <dd>{ada(unclaimedValue + bond.principal)} ADA</dd>
            </div>
            <div>
              <dt>Unclaimed coupons</dt>
              <dd>{ada(unclaimedValue)} ADA</dd>
            </div>
            <div>
              <dt>Principal claim</dt>
              <dd>{ada(bond.principal)} ADA</dd>
            </div>
          </dl>
        ) : null}

        <div className="row" style={{ gap: 12, marginBottom: 6 }}>
          <div className="meter" style={{ flex: 1 }}>
            <motion.i
              initial={{ width: 0 }}
              animate={{ width: `${(Math.min(bond.claimed, BOND_STEPS) / BOND_STEPS) * 100}%` }}
              transition={{ duration: reduce ? 0 : 0.9, ease: "easeOut" }}
            />
          </div>
          <span className="num tiny faint">step {Math.min(bond.claimed, BOND_STEPS)} of {BOND_STEPS}</span>
        </div>

        <div className="coupon-list" style={{ marginTop: 8 }}>
          {bond.coupons.map((amount, i) => {
            const step = i + 1;
            const at = bond.startedAt + step * stepMs;
            const claimed = step <= bond.claimed;
            const isDue = !claimed && t >= at;
            const held = bond.held.find((h) => h.step === step);
            return (
              <motion.div
                className="coupon"
                key={step}
                layout
                initial={reduce ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.05 }}
              >
                <div className="coupon-idx">
                  <b>{String(step).padStart(2, "0")}</b>
                  <span>{claimed ? (held ? "held" : "paid") : isDue ? "due" : "locked"}</span>
                </div>
                <div className="coupon-body">
                  <div className="t">
                    Coupon <b>+{ada(amount)} ADA</b>
                  </div>
                  <div className="m">
                    {claimed
                      ? held
                        ? "c-token in your wallet · redeem at the vault"
                        : "redeemed · paid"
                      : isDue
                        ? "the step has fallen due"
                        : `${dateTime(at)} · in ${countdown(at - t)}`}
                  </div>
                </div>
                <div className="coupon-side">
                  {isDue ? (
                    <button className="btn primary small" onClick={onClaim}>Claim</button>
                  ) : claimed ? (
                    held ? (
                      <button className="btn green small" onClick={() => onBurnStep(step)}>
                        Redeem {ada(held.amount)} ADA
                      </button>
                    ) : (
                      <span className="chip plain" style={{ transform: "none" }}>paid</span>
                    )
                  ) : (
                    <span className="chip plain" style={{ transform: "none" }}>locked</span>
                  )}
                </div>
              </motion.div>
            );
          })}

          <motion.div className="coupon" layout>
            <div className="coupon-idx">
              <b>§</b>
              <span>{bond.principalRedeemed ? "paid" : bond.graduated ? "held" : "locked"}</span>
            </div>
            <div className="coupon-body">
              <div className="t">
                Principal <b>{ada(bond.principal)} ADA</b>
              </div>
              <div className="m">
                {bond.principalRedeemed
                  ? "redeemed · paid"
                  : bond.graduated
                    ? "principal coupon in your wallet"
                    : matured
                      ? "maturity reached — graduate the certificate"
                      : `maturity ${dateTime(maturity)}`}
              </div>
            </div>
            <div className="coupon-side">
              {bond.principalHeld ? (
                <button className="btn green small" onClick={onRedeemPrincipal}>Redeem {ada(bond.principal)} ADA</button>
              ) : matured && !bond.graduated ? (
                <Stamp stamp={matured ? stamp : 0}>
                  <button className="btn primary small" onClick={onGraduate}>Graduate</button>
                </Stamp>
              ) : (
                <span className="chip plain" style={{ transform: "none" }}>{bond.principalRedeemed ? "paid" : "locked"}</span>
              )}
            </div>
          </motion.div>
        </div>

        <TearTray bond={bond} onBurn={onBurnStep} />

        <div className="spread" style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--rule)", flexWrap: "wrap", gap: 10 }}>
          <div className="row wrap">
            <button className="btn green small" onClick={onRedeem} disabled={heldValue === 0}>
              {heldValue > 0 ? `Redeem ${ada(heldValue)} ADA` : "Redeem coupons"}
            </button>
            <TransferPanel bond={bond} onTransfer={onTransfer} disabled={bond.graduated} toLabel={toLabel} />
          </div>
          <span className="mini-label">{bond.held.length} coupons held · {bond.redeemed} redeemed</span>
        </div>
      </div>
    </Reveal>
  );
}

function hitsDropZone(zone: HTMLDivElement | null, point: { x: number; y: number }, margin: number) {
  if (!zone) return false;
  const rect = zone.getBoundingClientRect();
  // Motion reports page coordinates; the drop zone rectangle is viewport-relative.
  const x = point.x - window.scrollX;
  const y = point.y - window.scrollY;
  return x > rect.left - margin && x < rect.right + margin &&
    y > rect.top - margin && y < rect.bottom + margin;
}

/** Tear a held coupon off the certificate and drag it into the vault. */
function TearTray({ bond, onBurn }: { bond: DemoBond; onBurn: (step: number) => void }) {
  const reduce = useStill();
  const zoneRef = useRef<HTMLDivElement>(null);
  const draggedStep = useRef<number | null>(null);
  const [over, setOver] = useState(false);

  if (bond.held.length === 0) return null;

  return (
    <div className="tear-tray">
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span className="mini-label">coupons in hand — tear one off</span>
        <div className="tear-stubs">
          <AnimatePresence>
            {bond.held.map((h) => (
              <motion.div
                key={h.step}
                className="tear-stub"
                layout
                drag={!reduce}
                dragSnapToOrigin
                dragElastic={0.22}
                whileDrag={{ scale: 1.06, rotate: -5, zIndex: 5 }}
                initial={false}
                exit={reduce ? { opacity: 0 } : { opacity: 0, rotate: 14, y: 18, scale: 0.8 }}
                onPointerDown={(event) => {
                  if (event.isPrimary) draggedStep.current = null;
                }}
                onDragStart={() => { draggedStep.current = h.step; }}
                onDrag={(_, info) => setOver(hitsDropZone(zoneRef.current, info.point, 18))}
                onDragEnd={(event, info) => {
                  setOver(false);
                  if (event.type === "pointerup" && hitsDropZone(zoneRef.current, info.point, 18)) onBurn(h.step);
                }}
                onClick={(event) => {
                  // Releasing a dragged stub can also click it, even outside the vault.
                  if (event.detail === 0 || draggedStep.current !== h.step) onBurn(h.step);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onBurn(h.step);
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label={`Redeem coupon ${h.step} for ${ada(h.amount)} ADA`}
              >
                <div className="k">COUPON {h.step}</div>
                <div className="v">+{ada(h.amount)}</div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      <div ref={zoneRef} className={`vault-slot ${over ? "over" : ""}`}>
        <div style={{ textAlign: "center" }}>
          <div className="t">The vault</div>
          <div className="s">{over ? "release to burn and pay" : "drag a coupon here to burn it"}</div>
        </div>
      </div>
    </div>
  );
}

/** Drag a slip of the certificate onto the buyer's docket (or click to sign). */
function TransferPanel({
  bond,
  onTransfer,
  disabled,
  toLabel,
}: {
  bond: DemoBond;
  onTransfer: () => void;
  disabled: boolean;
  toLabel: string;
}) {
  const reduce = useStill();
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const zoneRef = useRef<HTMLDivElement>(null);

  if (disabled) return null;

  return (
    <>
      <button className="btn primary small" onClick={() => setOpen((o) => !o)}>
        {open ? "Close the docket" : `Transfer to ${toLabel}`}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={reduce ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={reduce ? undefined : { opacity: 0, height: 0 }}
            style={{ width: "100%", overflow: "hidden" }}
          >
            <div className="sheet flat" style={{ marginTop: 12, background: "var(--sheet-2)" }}>
              <div className="mini-label">transfer certificate</div>
              <div className="dim small" style={{ marginTop: 4, marginBottom: 14 }}>
                Sign the transfer to hand over the certificate, or drag it to the buyer’s docket.
                Unclaimed coupons and the principal claim follow it.
              </div>
              <div className="row" style={{ alignItems: "stretch", gap: 16, flexWrap: "wrap" }}>
                <motion.div
                  drag={!reduce}
                  dragSnapToOrigin
                  dragElastic={0.18}
                  whileDrag={{ scale: 1.04, rotate: -3, zIndex: 5 }}
                  onDrag={(_, info) => setOver(hitsDropZone(zoneRef.current, info.point, 20))}
                  onDragEnd={(_, info) => {
                    setOver(false);
                    if (hitsDropZone(zoneRef.current, info.point, 20)) onTransfer();
                  }}
                  style={{
                    width: 168,
                    padding: "12px 14px",
                    border: "1.5px solid var(--ink)",
                    background: "linear-gradient(150deg,#f8f6ec,#e9e5d4)",
                    boxShadow: "2px 3px 0 rgba(30,35,43,0.18)",
                    cursor: reduce ? "default" : "grab",
                    touchAction: "none",
                    userSelect: "none",
                  }}
                >
                  <div className="spread">
                    <span className="mini-label">specimen</span>
                    <Seal size={30} label="§" />
                  </div>
                  <div className="serif" style={{ fontSize: 18, marginTop: 6 }}>{ada(bond.principal)} ADA</div>
                  <div className="mini-label" style={{ marginTop: 2 }}>{BOND_STEPS - bond.claimed} coupons remain</div>
                  <div className="hairline" style={{ margin: "8px 0" }} />
                  <div className="num tiny">{bond.id.toUpperCase()}</div>
                </motion.div>

                <div
                  ref={zoneRef}
                  className="dropzone"
                  style={{
                    flex: 1,
                    minWidth: 190,
                    minHeight: 120,
                    display: "grid",
                    placeItems: "center",
                    border: `1.5px ${over ? "solid" : "dashed"} ${over ? "var(--verm)" : "var(--rule)"}`,
                    background: over ? "var(--verm-soft)" : "rgba(245,244,234,0.4)",
                    color: over ? "var(--verm)" : "var(--faint)",
                    transition: "all 160ms",
                  }}
                >
                  <div style={{ textAlign: "center" }}>
                    <div className="serif" style={{ fontSize: 20 }}>Buyer's docket</div>
                    <div className="mini-label" style={{ marginTop: 4 }}>
                      {over ? "release to hand over" : "drag here — or press sign below"}
                    </div>
                  </div>
                </div>
              </div>
              <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
                <button className="btn primary small" onClick={onTransfer}>Sign the transfer</button>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
