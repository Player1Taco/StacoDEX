import { WETH, USDG } from "./addresses";

export type TokenInfo = {
  address: `0x${string}` | "ETH";
  symbol: string;
  name: string;
  decimals: number;
  isNative?: boolean;
  imported?: boolean;
};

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

export function pathAddress(t: TokenInfo): `0x${string}` {
  return t.isNative ? WETH : (t.address as `0x${string}`);
}

export function sameToken(a: TokenInfo, b: TokenInfo): boolean {
  return a.address.toLowerCase() === b.address.toLowerCase();
}
