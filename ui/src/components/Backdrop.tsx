import { useEffect, useMemo, useRef } from "react";
import { useStill } from "./Ink.js";

/**
 * The living engraving behind the page: three lathe-work wave layers
 * drifting at different speeds, a pointer-following ink bloom, and a slow
 * light sweep across the paper. Pure CSS transforms on pre-computed SVG
 * paths, so it costs no per-frame layout. `?still` / reduced motion freeze it.
 */
export function Backdrop() {
  const ref = useRef<HTMLDivElement>(null);
  const still = useStill();

  useEffect(() => {
    if (still) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.style.setProperty("--mx", `${e.clientX}px`);
        el.style.setProperty("--my", `${e.clientY}px`);
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
    };
  }, [still]);

  return (
    <div className="backdrop" ref={ref} aria-hidden="true">
      <div className="engrave-layer la"><Waves rows={34} amp={7} freq={0.0042} phase={0} /></div>
      <div className="engrave-layer lb"><Waves rows={20} amp={12} freq={0.0026} phase={1.7} /></div>
      <div className="engrave-layer lc"><Waves rows={12} amp={18} freq={0.0016} phase={3.1} /></div>
      <div className="ink-bloom" />
      <div className="sweep" />
    </div>
  );
}

function Waves({ rows, amp, freq, phase }: { rows: number; amp: number; freq: number; phase: number }) {
  const paths = useMemo(() => {
    const w = 1600;
    const h = 900;
    const out: string[] = [];
    for (let r = 0; r < rows; r++) {
      const y0 = (h / rows) * r + 6;
      let d = `M0 ${y0.toFixed(1)}`;
      for (let x = 0; x <= w; x += 24) {
        const y = y0 + Math.sin(x * freq + phase + r * 0.55) * amp + Math.sin(x * freq * 2.7 + r) * (amp * 0.35);
        d += `L${x} ${y.toFixed(1)}`;
      }
      out.push(d);
    }
    return out;
  }, [rows, amp, freq, phase]);

  return (
    <svg viewBox="0 0 1600 900" preserveAspectRatio="none" width="100%" height="100%">
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={i % 6 === 0 ? 0.9 : 0.45} />
      ))}
    </svg>
  );
}
