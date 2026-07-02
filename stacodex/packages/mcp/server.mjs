#!/usr/bin/env node
/**
 * StacoDEX MCP server (stdio)
 * ---------------------------
 * Gives any MCP-capable agent direct StacoDEX access on Robinhood Chain:
 *
 *   get_addresses  — chain + contract addresses and fee facts
 *   get_tokens     — curated default token list
 *   get_quote      — best-venue exact-in quote (raw base units)
 *   build_swap_tx  — unsigned {to, data, value} for a swap
 *
 * Security stance: this server READS the chain and ENCODES calldata. It never
 * holds keys, never signs, never broadcasts. Pair it with your own wallet
 * tooling. minAmountOut in built transactions is enforced on-chain, so stale
 * quotes revert rather than fill badly.
 *
 * Env:
 *   STACODEX_RPC_URL   default https://rpc.mainnet.chain.robinhood.com
 *   STACODEX_ROUTER    required for quotes/tx building
 *   STACODEX_FACTORY   optional (informational)
 *   STACODEX_WETH      default canonical Robinhood Chain WETH
 *   STACODEX_USDG      optional
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  createPublicClient,
  http,
  parseAbi,
  encodeFunctionData,
  isAddress,
  getAddress,
} from "viem";

const CHAIN_ID = Number(process.env.STACODEX_CHAIN_ID || 4663);
const RPC_URL = process.env.STACODEX_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const ROUTER = process.env.STACODEX_ROUTER || "";
const FACTORY = process.env.STACODEX_FACTORY || "";
const WETH = process.env.STACODEX_WETH || "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73";
const USDG = process.env.STACODEX_USDG || "";
const FEE_COLLECTOR = "0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5";
const EXPLORER = "https://robinhoodchain.blockscout.com";

const routerAbi = parseAbi([
  "function venues(uint16) view returns (address factory, bytes32 initCodeHash)",
  "function quoteExactIn(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256 feeAmount, uint256[] amounts)",
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
  "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) payable returns (uint256[] amounts)",
  "function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
]);

const client = createPublicClient({ transport: http(RPC_URL) });
const ZERO = "0x0000000000000000000000000000000000000000";

function json(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
function fail(message) {
  return { isError: true, content: [{ type: "text", text: message }] };
}
function requireRouter() {
  if (!ROUTER || !isAddress(ROUTER)) {
    throw new Error(
      "STACODEX_ROUTER env is not set (or invalid). Deploy the contracts, then restart this server with the router address."
    );
  }
}

/** Resolve "ETH" | address → path address; track native-ness. */
function resolveToken(raw) {
  const s = String(raw).trim();
  if (s.toUpperCase() === "ETH") return { addr: getAddress(WETH), native: true };
  if (!isAddress(s)) throw new Error(`Not an address or "ETH": ${s}`);
  return { addr: getAddress(s), native: false };
}

async function activeVenues() {
  const ids = [0];
  for (const id of [1, 2, 3]) {
    try {
      const [factory] = await client.readContract({
        address: ROUTER,
        abi: routerAbi,
        functionName: "venues",
        args: [id],
      });
      if (factory && factory !== ZERO) ids.push(id);
    } catch {
      /* unset slot */
    }
  }
  return ids;
}

async function bestQuote(tokenIn, tokenOut, amountIn, venuePin) {
  const paths =
    tokenIn.toLowerCase() === WETH.toLowerCase() || tokenOut.toLowerCase() === WETH.toLowerCase()
      ? [[tokenIn, tokenOut]]
      : [
          [tokenIn, tokenOut],
          [tokenIn, getAddress(WETH), tokenOut],
        ];
  const venues = venuePin !== undefined ? [venuePin] : await activeVenues();
  let best = null;
  for (const venueId of venues) {
    for (const path of paths) {
      try {
        const [feeAmount, amounts] = await client.readContract({
          address: ROUTER,
          abi: routerAbi,
          functionName: "quoteExactIn",
          args: [venueId, amountIn, path],
        });
        const out = amounts[amounts.length - 1];
        if (!best || out > best.amountOut) {
          best = { venueId, path, feeAmount, amounts: [...amounts], amountOut: out };
        }
      } catch {
        /* no pool on this route */
      }
    }
  }
  return best;
}

// ── server ──────────────────────────────────────────────────────────────────
const server = new McpServer({ name: "stacodex", version: "1.0.0" });

server.tool(
  "get_addresses",
  "StacoDEX chain + contract addresses, fee facts, and explorer links on Robinhood Chain.",
  {},
  async () =>
    json({
      chainId: CHAIN_ID,
      rpcUrl: RPC_URL,
      explorer: EXPLORER,
      router: ROUTER || "not configured — deploy first",
      factory: FACTORY || "not configured — deploy first",
      weth: WETH,
      usdg: USDG || "unset (Robinhood has not published the mainnet USDG address)",
      feeCollector: FEE_COLLECTOR,
      houseFeeBps: 25,
      houseFeeCapBps: 100,
      poolFeeBps: 30,
      notes:
        "Venue 0 = StacoDEX's own factory. Venue 1+ = owner-registered external V2 forks (Uniswap on Robinhood Chain once its addresses are published). venueId is always the LAST swap parameter.",
    })
);

server.tool(
  "get_tokens",
  "Curated default token list for StacoDEX. Any ERC-20 on the chain is tradable by address; Stock Tokens (ERC-8056) are excluded from defaults because corporate-action multipliers break xy=k pools.",
  {},
  async () =>
    json({
      chainId: CHAIN_ID,
      tokens: [
        { symbol: "ETH", name: "Ether", address: "ETH", decimals: 18, native: true },
        { symbol: "WETH", name: "Wrapped Ether", address: WETH, decimals: 18 },
        ...(USDG ? [{ symbol: "USDG", name: "Global Dollar", address: USDG, decimals: 6 }] : []),
      ],
      permissionless: true,
    })
);

server.tool(
  "get_quote",
  "Best exact-in swap quote across all registered venues. Amounts are RAW base-unit integers as strings. The 25 bps house fee is netted out of amountIn before routing; amountOut is what you'd actually receive.",
  {
    tokenIn: z.string().describe('ERC-20 address, or "ETH" for native ether'),
    tokenOut: z.string().describe('ERC-20 address, or "ETH" for native ether'),
    amountIn: z.string().describe("Gross input amount in raw base units (fee comes out of this)"),
    venueId: z.number().int().min(0).max(65535).optional().describe("Pin a venue instead of best-price routing"),
  },
  async ({ tokenIn, tokenOut, amountIn, venueId }) => {
    try {
      requireRouter();
      const tin = resolveToken(tokenIn);
      const tout = resolveToken(tokenOut);
      if (tin.addr.toLowerCase() === tout.addr.toLowerCase())
        return fail("tokenIn and tokenOut resolve to the same asset.");
      const amt = BigInt(amountIn);
      if (amt <= 0n) return fail("amountIn must be a positive integer string.");
      const q = await bestQuote(tin.addr, tout.addr, amt, venueId);
      if (!q) return fail("No liquidity route found on any registered venue.");
      return json({
        venueId: q.venueId,
        path: q.path,
        amountIn: amt.toString(),
        houseFee: q.feeAmount.toString(),
        netAmountIn: q.amounts[0].toString(),
        amountOut: q.amountOut.toString(),
        amounts: q.amounts.map((a) => a.toString()),
      });
    } catch (e) {
      return fail(e.message || String(e));
    }
  }
);

server.tool(
  "build_swap_tx",
  "Build an UNSIGNED exact-in swap transaction {chainId, to, data, value} plus any required ERC-20 approval. This server never signs — pair with your own wallet tooling. minAmountOut is enforced on-chain, so stale quotes revert.",
  {
    tokenIn: z.string().describe('ERC-20 address, or "ETH" for native ether'),
    tokenOut: z.string().describe('ERC-20 address, or "ETH" for native ether'),
    amountIn: z.string().describe("Gross input amount in raw base units"),
    recipient: z.string().describe("Address that receives tokenOut"),
    slippageBps: z.number().int().min(0).max(5000).default(50),
    venueId: z.number().int().min(0).max(65535).optional(),
    deadlineMinutes: z.number().int().min(1).max(120).default(20),
  },
  async ({ tokenIn, tokenOut, amountIn, recipient, slippageBps, venueId, deadlineMinutes }) => {
    try {
      requireRouter();
      const tin = resolveToken(tokenIn);
      const tout = resolveToken(tokenOut);
      if (!isAddress(recipient)) return fail("recipient is not a valid address.");
      const to = getAddress(recipient);
      const amt = BigInt(amountIn);
      if (amt <= 0n) return fail("amountIn must be a positive integer string.");
      if (tin.native && tout.native) return fail("Both sides are native ETH.");

      const q = await bestQuote(tin.addr, tout.addr, amt, venueId);
      if (!q) return fail("No liquidity route found on any registered venue.");
      const minOut = (q.amountOut * BigInt(10000 - slippageBps)) / 10000n;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineMinutes * 60);

      let data, value = "0", fn;
      if (tin.native) {
        fn = "swapExactETHForTokens";
        value = amt.toString();
        data = encodeFunctionData({
          abi: routerAbi,
          functionName: fn,
          args: [minOut, q.path, to, deadline, q.venueId],
        });
      } else if (tout.native) {
        fn = "swapExactTokensForETH";
        data = encodeFunctionData({
          abi: routerAbi,
          functionName: fn,
          args: [amt, minOut, q.path, to, deadline, q.venueId],
        });
      } else {
        fn = "swapExactTokensForTokens";
        data = encodeFunctionData({
          abi: routerAbi,
          functionName: fn,
          args: [amt, minOut, q.path, to, deadline, q.venueId],
        });
      }

      return json({
        quote: {
          venueId: q.venueId,
          path: q.path,
          amountOut: q.amountOut.toString(),
          minAmountOut: minOut.toString(),
          houseFee: q.feeAmount.toString(),
          slippageBps,
        },
        approval: tin.native
          ? null
          : { token: tin.addr, spender: getAddress(ROUTER), minAllowance: amt.toString() },
        tx: { chainId: CHAIN_ID, to: getAddress(ROUTER), function: fn, data, value },
        next: tin.native
          ? "Sign and broadcast tx as-is (value carries the ETH input)."
          : "1) Ensure allowance(token→spender) ≥ minAllowance. 2) Sign and broadcast tx.",
      });
    } catch (e) {
      return fail(e.message || String(e));
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error(`stacodex-mcp ready — chain ${CHAIN_ID}, router ${ROUTER || "(unset)"}`);
