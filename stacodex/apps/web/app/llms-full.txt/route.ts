import { ROUTER, FACTORY, WETH, FEE_COLLECTOR, DEPLOYED, SITE_URL, EXPLORER_URL } from "@/lib/addresses";
import { CHAIN_ID, RPC_URL } from "@/lib/chains";

export const dynamic = "force-dynamic";

export async function GET() {
  const R = DEPLOYED ? ROUTER : "<ROUTER — set after mainnet deploy>";
  const F =
    FACTORY !== "0x0000000000000000000000000000000000000000"
      ? FACTORY
      : "<FACTORY — set after mainnet deploy>";

  const body = `# StacoDEX — full technical reference (llms-full.txt)

StacoDEX is a Uniswap V2-style AMM on Robinhood Chain mainnet with a multi-venue
fee router. This file is the complete integration reference for LLMs and agents.

================================================================================
1. NETWORK
================================================================================
Chain:        Robinhood Chain mainnet (Arbitrum Orbit / Nitro L2 on Ethereum)
Chain ID:     ${CHAIN_ID}
RPC:          ${RPC_URL}
Explorer:     ${EXPLORER_URL} (Blockscout)
Currency:     ETH (bridged from Ethereum L1)
Blocks:       ~100 ms, first-come-first-served ordering (no public mempool auctions)
Note:         block.number returns an L1 estimate on Orbit chains; use the
              ArbSys precompile (0x64) for L2 block numbers if you need them.

================================================================================
2. CONTRACTS
================================================================================
StacoRouter:   ${R}
StacoFactory:  ${F}
WETH:          ${WETH}
Fee collector: ${FEE_COLLECTOR}

House fee:  25 bps (0.25%) taken from the INPUT token on every router swap,
            transferred to the fee collector. Hard cap: 100 bps (immutable).
Pool fee:   30 bps to LPs inside each pair (standard V2 xy=k math).
LP ops:     addLiquidity / removeLiquidity carry NO house fee and always use
            venue 0 (StacoDEX's own factory).
Venues:     venueId 0 = StacoFactory (immutable at construction).
            venueId 1+ = external V2 forks registered by the owner via a
            probe-verified setVenue (the router computes pairFor with the
            candidate initCodeHash and verifies it against factory.getPair
            before accepting). Expected venue 1: Uniswap's Robinhood Chain
            deployment, once its addresses are published.
Ownership:  two-step transfer. Owner can ONLY: register venues, set fee ≤ 100
            bps, change fee collector, rescue stuck tokens/ETH from the router
            itself. Owner CANNOT touch pools, LP funds, or user allowances.

================================================================================
3. ROUTER ABI (canonical signatures — venueId is always the LAST swap param)
================================================================================
Views:
  function WETH() view returns (address)
  function feeBps() view returns (uint16)
  function feeCollector() view returns (address)
  function venues(uint16) view returns (address factory, bytes32 initCodeHash)
  function pairFor(uint16 venueId, address tokenA, address tokenB) view returns (address)
  function getReserves(uint16 venueId, address tokenA, address tokenB) view returns (uint256, uint256)
  function getAmountsOut(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256[] amounts)
  function getAmountsIn(uint16 venueId, uint256 amountOut, address[] path) view returns (uint256[] amounts)
  function quoteExactIn(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256 feeAmount, uint256[] amounts)
  function quoteExactOut(uint16 venueId, uint256 amountOut, address[] path) view returns (uint256 grossAmountIn, uint256 feeAmount, uint256[] amounts)

Swaps (exact in):
  swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId)
  swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) payable
  swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId)

Swaps (exact out):
  swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, address[] path, address to, uint256 deadline, uint16 venueId)
  swapTokensForExactETH(uint256 amountOut, uint256 amountInMax, address[] path, address to, uint256 deadline, uint16 venueId)
  swapETHForExactTokens(uint256 amountOut, address[] path, address to, uint256 deadline, uint16 venueId) payable

Fee-on-transfer variants:
  swapExactTokensForTokensSupportingFeeOnTransferTokens(...same + venueId)
  swapExactETHForTokensSupportingFeeOnTransferTokens(...same + venueId) payable
  swapExactTokensForETHSupportingFeeOnTransferTokens(...same + venueId)

Liquidity (venue 0 only, fee-free, canonical V2 param order, NO venueId):
  addLiquidity(address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline)
  addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) payable
  removeLiquidity(address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline)
  removeLiquidityETH(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline)
  removeLiquidityETHSupportingFeeOnTransferTokens(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline)

Events:
  event SwapWithFee(address indexed sender, address indexed tokenIn, address indexed tokenOut, address recipient, uint16 venueId, uint256 amountIn, uint256 amountOut, uint256 feeAmount)
    - amountIn is GROSS (fee included); feeAmount is the 25 bps slice.
    - This event powers the public leaderboard at /leaderboard.
  event VenueSet(uint16 indexed venueId, address factory, bytes32 initCodeHash)

Fee semantics agents must know:
  - Exact-in: fee = amountIn * feeBps / 10000, net = amountIn - fee is routed.
    quoteExactIn already nets the fee; amounts[amounts.length-1] is receivable.
  - Exact-out: router computes required net input for amountOut, then grosses
    UP so the fee comes out of what you send: gross = ceil(net * 10000 / (10000 - feeBps)).
    quoteExactOut returns that gross. Set amountInMax from it, not from net.

Factory ABI (beyond standard V2):
  function pairCodeHash() view returns (bytes32)   // CREATE2 init code hash
Pair: standard UniswapV2Pair, callback renamed stacoCall(address,uint256,uint256,bytes).

================================================================================
4. HTTP API (${SITE_URL})
================================================================================
GET /api/v1/quote
  Params: tokenIn, tokenOut (address or "ETH"), amountIn (raw base-unit int),
          recipient (optional — required for calldata), slippageBps (default 50),
          venueId (optional pin).
  Returns: { chainId, router, quote{venueId, venueName, path[], amountIn,
             houseFee, houseFeeBps, netAmountIn, amountOut, minAmountOut,
             slippageBps, deadline, amounts[]},
             approval{token, spender, minAllowance} | null,
             tx{chainId, to, data, value, function} | null }
  Flow: (1) call with recipient → (2) if approval non-null, ensure ERC-20
        allowance → (3) sign & broadcast tx as-is. minAmountOut is enforced
        on-chain, so a stale quote reverts rather than filling badly.

GET /api/v1/tokens      → curated defaults, addresses, live pair count
GET /api/v1/leaderboard → { updatedAt, fromBlock, toBlock, totalSwaps, rows[] }
GET /openapi.json       → OpenAPI 3.1 spec for the above
GET /tokenlist.json     → Uniswap token-list format
GET /llms.txt           → short version of this file

All endpoints: GET, no auth, JSON, amounts as decimal strings of raw integers.

================================================================================
5. MCP SERVER (packages/mcp in the repo)
================================================================================
stdio server, tools:
  get_addresses  → chain + contract addresses
  get_tokens     → curated token list
  get_quote      → best-venue quote (raw amounts in/out)
  build_swap_tx  → unsigned {to, data, value} for a swap
Env: STACODEX_RPC_URL, STACODEX_ROUTER, STACODEX_FACTORY.
Signing is intentionally out of scope — bring your own key management.

================================================================================
6. TOKEN POLICY
================================================================================
Permissionless: any ERC-20 trades by address; anyone can create pools.
Curated defaults: ETH (native), WETH${""}, USDG when its mainnet address is published.
Stock Tokens (tokenized equities): NOT default-listed. They implement ERC-8056
uiMultiplier() corporate-action scaling — a split/dividend changes the
multiplier and reprices raw token balances discontinuously, which lets
arbitrageurs extract LP value at every corporate action. Constant-product
pools are the wrong venue for them; they trade via RFQ elsewhere. Users may
still import any address; an unverified-token warning is shown and the risk
sits with the user.

================================================================================
7. LEADERBOARD ("The Degen Menu")
================================================================================
Built from SwapWithFee logs by ops/indexer (chunked eth_getLogs → aggregates
per sender: swap count + WETH-leg volume → writes public/leaderboard.json).
Ranks: #1 EL JEFE, top 3 GRANDE, top 10 COMBO PLATE, rest STREET TACO.
Purely cosmetic. No points program, no token, no airdrop implied. There is no
STACO token; anything claiming otherwise is a scam.

================================================================================
8. TRUST & VERIFICATION
================================================================================
Verify router/factory source on Blockscout: ${EXPLORER_URL}
Fee collector is a plain EOA (${FEE_COLLECTOR}) — fees are visible on-chain.
Contracts are immutable; no proxy, no upgrade path, no pause switch on pools.
Nothing on this site is investment advice. Trading can lose everything.
`;
  return new Response(body, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
