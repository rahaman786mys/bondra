/** Formatting helpers. All amounts are lovelace (1 ADA = 1e6). */

export const ADA = 1_000_000;

export function ada(lovelace: bigint | number, digits = 2): string {
  const n = typeof lovelace === "bigint" ? Number(lovelace) : lovelace;
  return (n / ADA).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function int(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function pct(bps: number, digits = 2): string {
  return `${(bps / 100).toFixed(digits)}%`;
}

export function shortHash(hash: string, head = 8, tail = 6): string {
  if (hash.length <= head + tail + 1) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function shortAddress(addr: string): string {
  return `${addr.slice(0, 12)}…${addr.slice(-8)}`;
}

export function countdown(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function dateTime(ms: number): string {
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Public explorer base for a network; undefined for Simulation/devnet. */
export function explorerBaseFor(network: string | undefined): string | undefined {
  if (network === "mainnet") return "https://cardanoscan.io/transaction/";
  if (network === "preprod") return "https://preprod.cardanoscan.io/transaction/";
  if (network === "preview") return "https://preview.cardanoscan.io/transaction/";
  return undefined;
}
