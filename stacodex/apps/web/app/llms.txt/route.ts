import { ROUTER, FACTORY, WETH, FEE_COLLECTOR, DEPLOYED, SITE_URL, EXPLORER_URL } from "@/lib/addresses";
import { CHAIN_ID, RPC_URL } from "@/lib/chains";

export const dynamic = "force-dynamic";

export async function GET() {
  const body = `# StacoDEX

> StacoDEX (the name is a play on Stocks + Tacos) is a Uniswap V2-style decentralized exchange on Robinhood Chain mainnet (chain ID ${CHAIN_ID}, an Arbitrum Orbit L2). Swaps route through the StacoRouter, which charges a transparent 0.25% (25 bps) house fee on the input token and can route across multiple V2 venues for best price. Pools are permissionless; any ERC-20 is tradable by address. There is no STACO token — the taco is a brand, not a coin.

## Key facts

- Chain: Robinhood Chain mainnet, chainId ${CHAIN_ID}, RPC ${RPC_URL}
- Explorer: ${EXPLORER_URL}
- StacoRouter: ${DEPLOYED ? ROUTER : "pending deployment (set post-launch)"}
- StacoFactory: ${FACTORY !== "0x0000000000000000000000000000000000000000" ? FACTORY : "pending deployment (set post-launch)"}
- WETH: ${WETH}
- Fee collector: ${FEE_COLLECTOR}
- House fee: 25 bps on input token, hard-capped at 100 bps in immutable code
- Pool fee: 30 bps to LPs (standard Uniswap V2 math)
- Venue 0 = StacoDEX's own factory; venue 1+ = owner-registered external V2 forks (Uniswap on Robinhood Chain once published). Best-price routing across venues.
- LP add/remove carries NO house fee.
- Stock Tokens (ERC-8056 uiMultiplier assets) are excluded from default lists because corporate-action multipliers reprice raw balances and break constant-product pools.

## For AI agents

- [Quote + calldata API](${SITE_URL}/api/v1/quote): GET returns best route AND unsigned transaction. Params: tokenIn, tokenOut ("ETH" for native), amountIn (raw base units), recipient, slippageBps (default 50), optional venueId.
- [Token list API](${SITE_URL}/api/v1/tokens): curated defaults + protocol addresses.
- [Leaderboard API](${SITE_URL}/api/v1/leaderboard): swap-count/volume rankings from on-chain SwapWithFee events.
- [OpenAPI spec](${SITE_URL}/openapi.json)
- [Token list (Uniswap format)](${SITE_URL}/tokenlist.json)
- [Agent integration guide](${SITE_URL}/agents): REST, MCP server, and raw-contract paths.
- [Full technical reference](${SITE_URL}/llms-full.txt)

## Pages

- [Swap](${SITE_URL}/): the main swap UI.
- [Pool](${SITE_URL}/pool): add/remove liquidity, seed new pairs.
- [Tokens](${SITE_URL}/tokens): live pools and per-token detail pages at /tokens/{address}.
- [Leaderboard](${SITE_URL}/leaderboard): "The Degen Menu" — swap rankings.

## Safety model

The API returns unsigned calldata only; keys never leave the caller. minAmountOut is enforced on-chain, so stale quotes revert. The router only moves ERC-20s under explicit approvals. Contracts are immutable; owner powers are limited to registering venues (probe-verified), adjusting fee ≤ 1%, and changing the fee collector.
`;
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
