import { routerAbi } from "./abis";
import { ROUTER, WETH, ZERO } from "./addresses";

/**
 * Minimal structural type for anything that can read contracts — wagmi's
 * usePublicClient result, our serverClient, a test double. Avoids viem's
 * bare-`PublicClient` overload widening (the authorizationList trap).
 */
export type ChainReader = {
  readContract(args: any): Promise<unknown>;
};

export type Quote = {
  venueId: number;
  venueName: string;
  path: `0x${string}`[];
  amountIn: bigint; // gross, fee included
  feeAmount: bigint; // in input token
  netIn: bigint;
  amountOut: bigint;
  amounts: bigint[];
};

export const VENUE_NAMES: Record<number, string> = {
  0: "StacoDEX",
  1: "Uniswap",
};

/** Which venues are live on the router right now (venue 0 always is). */
export async function activeVenues(client: ChainReader): Promise<number[]> {
  const ids = [0];
  // Probe a small window of external venue slots. Owner registers Uniswap as
  // venue 1 once its Robinhood Chain addresses are published.
  for (const id of [1, 2, 3]) {
    try {
      const [factory] = (await client.readContract({
        address: ROUTER,
        abi: routerAbi,
        functionName: "venues",
        args: [id],
      })) as readonly [`0x${string}`, `0x${string}`];
      if (factory && factory !== ZERO) ids.push(id);
    } catch {
      /* unset venue slot */
    }
  }
  return ids;
}

function candidatePaths(tokenIn: `0x${string}`, tokenOut: `0x${string}`): `0x${string}`[][] {
  const direct: `0x${string}`[] = [tokenIn, tokenOut];
  if (
    tokenIn.toLowerCase() === WETH.toLowerCase() ||
    tokenOut.toLowerCase() === WETH.toLowerCase()
  ) {
    return [direct];
  }
  return [direct, [tokenIn, WETH, tokenOut]];
}

/**
 * Best exact-in quote across all registered venues and candidate paths.
 * Non-existent pairs revert inside getAmountsOut; we just skip those routes.
 */
export async function bestQuoteExactIn(
  client: ChainReader,
  tokenIn: `0x${string}`,
  tokenOut: `0x${string}`,
  amountIn: bigint,
  forceVenue?: number
): Promise<Quote | null> {
  const venues = forceVenue !== undefined ? [forceVenue] : await activeVenues(client);
  const paths = candidatePaths(tokenIn, tokenOut);
  let best: Quote | null = null;

  for (const venueId of venues) {
    for (const path of paths) {
      try {
        const [feeAmount, amounts] = (await client.readContract({
          address: ROUTER,
          abi: routerAbi,
          functionName: "quoteExactIn",
          args: [venueId, amountIn, path],
        })) as readonly [bigint, readonly bigint[]];
        const out = amounts[amounts.length - 1];
        if (!best || out > best.amountOut) {
          best = {
            venueId,
            venueName: VENUE_NAMES[venueId] ?? `Venue ${venueId}`,
            path,
            amountIn,
            feeAmount,
            netIn: amounts[0],
            amountOut: out,
            amounts: [...amounts],
          };
        }
      } catch {
        /* no pair / no liquidity on this route */
      }
    }
  }
  return best;
}
