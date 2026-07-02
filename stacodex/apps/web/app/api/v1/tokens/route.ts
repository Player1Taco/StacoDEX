import { NextResponse } from "next/server";
import { serverClient } from "@/lib/serverClient";
import { factoryAbi } from "@/lib/abis";
import { DEFAULT_TOKENS } from "@/lib/tokens";
import { FACTORY, ROUTER, WETH, DEPLOYED, FEE_COLLECTOR } from "@/lib/addresses";
import { CHAIN_ID } from "@/lib/chains";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/tokens
 * Curated token list + protocol addresses + live pair count. Any ERC-20 on
 * Robinhood Chain is tradable by address; this list is just the defaults the
 * UI ships with. Stock Tokens (ERC-8056 uiMultiplier assets) are deliberately
 * excluded — corporate-action multipliers reprice raw balances and would let
 * arbitrageurs drain constant-product LPs.
 */
export async function GET() {
  let pairCount: number | null = null;
  if (DEPLOYED && FACTORY !== "0x0000000000000000000000000000000000000000") {
    try {
      const n = await serverClient().readContract({
        address: FACTORY,
        abi: factoryAbi,
        functionName: "allPairsLength",
      });
      pairCount = Number(n);
    } catch {
      pairCount = null;
    }
  }

  return NextResponse.json({
    chainId: CHAIN_ID,
    addresses: {
      router: ROUTER,
      factory: FACTORY,
      weth: WETH,
      feeCollector: FEE_COLLECTOR,
    },
    houseFeeBps: 25,
    poolFeeBps: 30,
    pairCount,
    tokens: DEFAULT_TOKENS.map((t) => ({
      address: t.address,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      native: !!t.isNative,
    })),
    policy: {
      permissionless: true,
      importByAddress: true,
      stockTokens:
        "Not listed by default: ERC-8056 uiMultiplier corporate actions reprice raw balances and break xy=k pools. Trade them on RFQ venues.",
    },
  });
}
