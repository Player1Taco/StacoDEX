import { NextRequest, NextResponse } from "next/server";
import { encodeFunctionData, isAddress, getAddress } from "viem";
import { serverClient } from "@/lib/serverClient";
import { bestQuoteExactIn } from "@/lib/quote";
import { routerAbi } from "@/lib/abis";
import { ROUTER, WETH, DEPLOYED, EXPLORER_URL } from "@/lib/addresses";
import { CHAIN_ID } from "@/lib/chains";
import { applySlippage } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/quote
 *
 * The one endpoint an agent needs to trade on StacoDEX. Returns the best
 * route across all registered venues AND the exact unsigned transaction to
 * send. Amounts are raw integers (base units) — no decimals math server-side.
 *
 * Query params:
 *   tokenIn    address, or "ETH" for native ether
 *   tokenOut   address, or "ETH" for native ether
 *   amountIn   raw integer amount of tokenIn (gross — the 25 bps house fee
 *              comes out of this)
 *   recipient  address that receives tokenOut (default: must be supplied to
 *              get calldata; quote-only works without it)
 *   slippageBps  optional, default 50 (0.50%)
 *   venueId    optional — pin a venue instead of best-price routing
 *
 * Response: { quote, tx, approval } — see /agents for the full contract.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;

  if (!DEPLOYED) {
    return NextResponse.json(
      {
        error: "not_deployed",
        message:
          "StacoDEX contracts are not configured yet. Set NEXT_PUBLIC_ROUTER_ADDRESS after mainnet deployment.",
      },
      { status: 503 }
    );
  }

  const rawIn = (q.get("tokenIn") || "").trim();
  const rawOut = (q.get("tokenOut") || "").trim();
  const rawAmount = (q.get("amountIn") || "").trim();
  const recipientRaw = (q.get("recipient") || "").trim();
  const slippageBps = clampInt(q.get("slippageBps"), 0, 5000, 50);
  const venueParam = q.get("venueId");
  const forceVenue =
    venueParam !== null && venueParam !== "" ? clampInt(venueParam, 0, 65535, 0) : undefined;

  const inIsEth = rawIn.toUpperCase() === "ETH";
  const outIsEth = rawOut.toUpperCase() === "ETH";

  if (!inIsEth && !isAddress(rawIn))
    return err("bad_token_in", "tokenIn must be an ERC-20 address or the string 'ETH'.");
  if (!outIsEth && !isAddress(rawOut))
    return err("bad_token_out", "tokenOut must be an ERC-20 address or the string 'ETH'.");
  if (inIsEth && outIsEth)
    return err("same_token", "tokenIn and tokenOut are both native ETH.");

  let amountIn: bigint;
  try {
    amountIn = BigInt(rawAmount);
    if (amountIn <= 0n) throw new Error();
  } catch {
    return err("bad_amount", "amountIn must be a positive raw integer (base units).");
  }

  const pathIn = inIsEth ? WETH : getAddress(rawIn);
  const pathOut = outIsEth ? WETH : getAddress(rawOut);
  if (pathIn.toLowerCase() === pathOut.toLowerCase())
    return err("same_token", "tokenIn and tokenOut resolve to the same asset.");

  const recipient =
    recipientRaw && isAddress(recipientRaw) ? getAddress(recipientRaw) : null;
  if (recipientRaw && !recipient)
    return err("bad_recipient", "recipient is not a valid address.");

  const client = serverClient();
  const quote = await bestQuoteExactIn(client, pathIn, pathOut, amountIn, forceVenue);

  if (!quote) {
    return NextResponse.json(
      {
        error: "no_route",
        message:
          "No liquidity route found for this pair on any registered venue. Try routing via WETH manually, or seed the pool at /pool.",
      },
      { status: 404 }
    );
  }

  const minOut = applySlippage(quote.amountOut, slippageBps);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 20 * 60);

  // Build unsigned calldata only when we know who receives the output.
  let tx: null | {
    chainId: number;
    to: `0x${string}`;
    data: `0x${string}`;
    value: string;
    function: string;
  } = null;
  let approval: null | {
    token: `0x${string}`;
    spender: `0x${string}`;
    minAllowance: string;
  } = null;

  if (recipient) {
    if (inIsEth) {
      tx = {
        chainId: CHAIN_ID,
        to: ROUTER,
        function: "swapExactETHForTokens",
        value: amountIn.toString(),
        data: encodeFunctionData({
          abi: routerAbi,
          functionName: "swapExactETHForTokens",
          args: [minOut, quote.path, recipient, deadline, quote.venueId],
        }),
      };
    } else if (outIsEth) {
      tx = {
        chainId: CHAIN_ID,
        to: ROUTER,
        function: "swapExactTokensForETH",
        value: "0",
        data: encodeFunctionData({
          abi: routerAbi,
          functionName: "swapExactTokensForETH",
          args: [amountIn, minOut, quote.path, recipient, deadline, quote.venueId],
        }),
      };
      approval = { token: pathIn, spender: ROUTER, minAllowance: amountIn.toString() };
    } else {
      tx = {
        chainId: CHAIN_ID,
        to: ROUTER,
        function: "swapExactTokensForTokens",
        value: "0",
        data: encodeFunctionData({
          abi: routerAbi,
          functionName: "swapExactTokensForTokens",
          args: [amountIn, minOut, quote.path, recipient, deadline, quote.venueId],
        }),
      };
      approval = { token: pathIn, spender: ROUTER, minAllowance: amountIn.toString() };
    }
  }

  return NextResponse.json({
    chainId: CHAIN_ID,
    router: ROUTER,
    explorer: EXPLORER_URL,
    quote: {
      venueId: quote.venueId,
      venueName: quote.venueName,
      path: quote.path,
      amountIn: quote.amountIn.toString(),
      houseFee: quote.feeAmount.toString(),
      houseFeeBps: 25,
      netAmountIn: quote.netIn.toString(),
      amountOut: quote.amountOut.toString(),
      minAmountOut: minOut.toString(),
      slippageBps,
      deadline: deadline.toString(),
      amounts: quote.amounts.map((a) => a.toString()),
    },
    approval,
    tx,
    note: recipient
      ? approval
        ? "Ensure allowance(token→router) ≥ minAllowance before sending tx."
        : "Send tx as-is; value field carries the ETH input."
      : "Pass ?recipient=0x… to also receive ready-to-sign calldata.",
  });
}

function clampInt(v: string | null, min: number, max: number, dflt: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function err(code: string, message: string) {
  return NextResponse.json({ error: code, message }, { status: 400 });
}
