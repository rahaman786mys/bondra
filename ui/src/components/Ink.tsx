import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";

/* ————————————————————————————————————————————————————————————————
   Ink — the graphics/motion primitives of the issuing-house identity.
   ———————————————————————————————————————————————————————————————— */

/**
 * Reduced motion, plus a `?still` URL flag that jumps every orchestrated
 * animation to its end state. `?still` is what the demo recording and the
 * screenshot pass use: the in-app-browser throttles rAF, so JS-driven
 * springs would otherwise be caught mid-flight.
 */
export function useStill(): boolean {
  const reduce = useReducedMotion();
  const still =
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("still");
  return Boolean(reduce || still);
}

/**
 * A guilloché rosette: concentric hypotrochoid-like curves drawn as SVG
 * paths. `draw` animates the stroke on mount (one orchestrated reveal);
 * `spin` keeps a slow rotation for ambient depth.
 */
export function Guilloche({
  size = 420,
  rings = 22,
  petals = 7,
  color = "currentColor",
  opacity = 0.5,
  spin = false,
  draw = true,
  className = "",
  style,
}: {
  size?: number;
  rings?: number;
  petals?: number;
  color?: string;
  opacity?: number;
  spin?: boolean;
  draw?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const reduce = useStill();
  const paths = useMemo(() => {
    const out: string[] = [];
    const c = size / 2;
    for (let r = 0; r < rings; r++) {
      const a = 0.18 + (r / rings) * 0.78; // radius scale
      const b = 0.09 + ((r * 3) % 11) / 40; // modulation depth
      const k = petals + (r % 3) * 2; // petal count per curve
      const steps = 240;
      let d = "";
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const R = c * a * (1 + b * Math.sin(k * t + r));
        const x = c + R * Math.cos(t);
        const y = c + R * Math.sin(t);
        d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      }
      out.push(d + "Z");
    }
    return out;
  }, [size, rings, petals]);

  return (
    <svg
      className={`guilloche ${spin && !reduce ? "spin" : ""} ${className}`}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ opacity, color, ...style }}
      aria-hidden="true"
    >
      {paths.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          fill="none"
          stroke="currentColor"
          strokeWidth={i % 5 === 0 ? 0.9 : 0.4}
          initial={draw && !reduce ? { pathLength: 0, opacity: 0 } : false}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 2.4, delay: 0.15 + i * 0.035, ease: "easeOut" }}
        />
      ))}
    </svg>
  );
}

/** A three-dimensional coin/seal that turns slowly; used as a certificate mark. */
export function Seal({ size = 92, label = "B" }: { size?: number; label?: string }) {
  const reduce = useStill();
  return (
    <div className="seal-scene" style={{ width: size, height: size }} aria-hidden="true">
      <div className="seal" style={{ width: size, height: size, animationPlayState: reduce ? "paused" : undefined }}>
        <div className="seal-face">
          <span className="seal-mono" style={{ fontSize: size * 0.3 }}>{label}</span>
        </div>
        <div className="seal-face back">
          <span className="seal-mono" style={{ fontSize: size * 0.22 }}>§</span>
        </div>
      </div>
    </div>
  );
}

/** Spring-counted number; digits stay in the mono face. */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString("en-US"),
  className,
}: {
  value: number;
  format?: (n: number) => string;
  className?: string;
}) {
  const reduce = useStill();
  const spring = useSpring(0, { stiffness: 60, damping: 18, mass: 0.9 });
  const [text, setText] = useState(format(reduce ? value : 0));
  const latest = useRef(value);

  useEffect(() => {
    latest.current = value;
    if (reduce) {
      setText(format(value));
      return;
    }
    spring.set(value);
  }, [value, format, reduce, spring]);

  useEffect(() => {
    const unsub = spring.on("change", (v) => setText(format(v)));
    return unsub;
  }, [spring, format]);

  return <span className={className}>{text}</span>;
}

/** Scroll reveal — one quiet fade/rise per section, not per card. */
export function Reveal({
  children,
  delay = 0,
  y = 14,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduce = useStill();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.55, delay, ease: [0.22, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

/**
 * Pointer-tilt wrapper: the sheet leans toward the cursor, with the inner
 * layers separating slightly in 3D (parallax depth).
 */
export function Tilt({
  children,
  max = 7,
  className = "",
  style,
}: {
  children: ReactNode;
  max?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const reduce = useStill();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 110, damping: 16 });
  const sry = useSpring(ry, { stiffness: 110, damping: 16 });

  if (reduce) return <div className={className} style={style}>{children}</div>;

  return (
    <div
      className={`cert-wrap ${className}`}
      style={style}
      onPointerMove={(e) => {
        const el = e.currentTarget as HTMLElement;
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        ry.set(px * max * 2);
        rx.set(-py * max * 2);
      }}
      onPointerLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
    >
      <motion.div style={{ rotateX: srx, rotateY: sry, transformStyle: "preserve-3d" }}>
        {children}
      </motion.div>
    </div>
  );
}

/** A press-stamp: fires a short impact animation whenever `stamp` changes. */
export function Stamp({
  stamp,
  children,
  className = "",
  color = "var(--verm)",
}: {
  stamp: number;
  children: ReactNode;
  className?: string;
  color?: string;
}) {
  const reduce = useStill();
  const [ring, setRing] = useState<number | null>(null);
  useEffect(() => {
    if (!stamp) return;
    setRing(stamp);
    const t = setTimeout(() => setRing(null), 700);
    return () => clearTimeout(t);
  }, [stamp]);

  return (
    <div className={`stamp-scene ${className}`} style={{ position: "relative", display: "inline-flex" }}>
      <motion.div
        key={stamp}
        initial={reduce || !stamp ? false : { scale: 1.6, opacity: 0, rotate: -14 }}
        animate={{ scale: 1, opacity: 1, rotate: -3 }}
        transition={{ type: "spring", stiffness: 420, damping: 22 }}
        style={{ display: "inline-flex" }}
      >
        {children}
      </motion.div>
      {ring !== null ? (
        <motion.span
          aria-hidden
          initial={{ opacity: 0.5, scale: 0.7 }}
          animate={{ opacity: 0, scale: 1.5 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          style={{
            position: "absolute",
            inset: -8,
            border: `1.5px solid ${color}`,
            borderRadius: 2,
            pointerEvents: "none",
          }}
        />
      ) : null}
    </div>
  );
}

/** A signature-style flourish used under section titles. */
export function Flouroosh({ width = 180, color = "var(--rule)" }: { width?: number; color?: string }) {
  return (
    <svg width={width} height={14} viewBox="0 0 180 14" aria-hidden="true" style={{ display: "block", color }}>
      <path
        d="M1 9c22-9 34 5 55 1s27-9 48-4 30 8 51 2 21-4 24-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export type { MotionValue };
