import { WETH, USDG } from "./addresses";

export type TokenInfo = {
  address: `0x${string}` | "ETH";
  symbol: string;
  name: string;
  decimals: number;
  isNative?: boolean;
  imported?: boolean;
};

/**
 * Curated defaults. Deliberately minimal at launch: native ETH, canonical
 * WETH, and USDG (once Robinhood publishes the mainnet address and it is set
 * in env). Stock Tokens are intentionally NOT listed here — they implement
 * ERC-8056 corporate-action multipliers, which reprice raw balances
 * discontinuously and would let arbitrageurs drain xy=k LPs at every
 * corporate action. They belong on RFQ venues, not V2 pools. Anyone can
 * still trade any ERC-20 by pasting its address (see import flow).
 */
export const NATIVE_ETH: TokenInfo = {
  address: "ETH",
  symbol: "ETH",
  name: "Ether",
  decimals: 18,
  isNative: true,
};

export const DEFAULT_TOKENS: TokenInfo[] = [
  NATIVE_ETH,
  { address: WETH, symbol: "WETH", name: "Wrapped Ether", decimals: 18 },
  ...(USDG
    ? [{ address: USDG as `0x${string}`, symbol: "USDG", name: "Global Dollar", decimals: 6 }]
    : []),
];

const LS_KEY = "stacodex.importedTokens.v1";

export function loadImportedTokens(): TokenInfo[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as TokenInfo[];
    return Array.isArray(arr) ? arr.map((t) => ({ ...t, imported: true })) : [];
  } catch {
    return [];
  }
}

export function saveImportedToken(t: TokenInfo) {
  if (typeof window === "undefined") return;
  const existing = loadImportedTokens().filter(
    (x) => x.address.toLowerCase() !== t.address.toLowerCase()
  );
  window.localStorage.setItem(
    LS_KEY,
    JSON.stringify([...existing, { ...t, imported: true }])
  );
}

export function allTokens(): TokenInfo[] {
  const imported = loadImportedTokens();
  const seen = new Set(DEFAULT_TOKENS.map((t) => t.address.toLowerCase()));
  return [...DEFAULT_TOKENS, ...imported.filter((t) => !seen.has(t.address.toLowerCase()))];
}

/** Resolve the on-path address (native ETH routes through WETH). */
export function pathAddress(t: TokenInfo): `0x${string}` {
  return t.isNative ? WETH : (t.address as `0x${string}`);
}

export function sameToken(a: TokenInfo, b: TokenInfo): boolean {
  return a.address.toLowerCase() === b.address.toLowerCase();
}
