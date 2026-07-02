import { formatUnits, parseUnits } from "viem";

export function fmt(amount: bigint | undefined, decimals: number, dp = 6): string {
  if (amount === undefined || amount === null) return "—";
  const s = formatUnits(amount, decimals);
  const [i, f] = s.split(".");
  if (!f) return withCommas(i);
  const trimmed = f.slice(0, dp).replace(/0+$/, "");
  return trimmed ? `${withCommas(i)}.${trimmed}` : withCommas(i);
}

function withCommas(i: string): string {
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function parseAmount(v: string, decimals: number): bigint | null {
  if (!v || v === "." || Number.isNaN(Number(v))) return null;
  try {
    const b = parseUnits(v as `${number}`, decimals);
    return b > 0n ? b : null;
  } catch {
    return null;
  }
}

export function short(addr: string): string {
  return addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : "";
}

export function deadlineFromNow(minutes = 20): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + minutes * 60);
}

export function applySlippage(amountOut: bigint, bps: number): bigint {
  return (amountOut * BigInt(10000 - bps)) / 10000n;
}
