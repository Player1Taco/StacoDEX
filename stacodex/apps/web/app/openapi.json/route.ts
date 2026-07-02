import { SITE_URL } from "@/lib/addresses";
import { CHAIN_ID } from "@/lib/chains";

export const dynamic = "force-dynamic";

export async function GET() {
  const spec = {
    openapi: "3.1.0",
    info: {
      title: "StacoDEX Agent API",
      version: "1.0.0",
      description:
        "Quote-and-calldata API for StacoDEX, a Uniswap V2-style DEX on Robinhood Chain (chainId " +
        CHAIN_ID +
        "). All token amounts are raw base-unit integers encoded as decimal strings. The API returns unsigned transactions only; signing stays with the caller. See /llms-full.txt for the full protocol reference.",
    },
    servers: [{ url: SITE_URL }],
    paths: {
      "/api/v1/quote": {
        get: {
          operationId: "getQuote",
          summary: "Best-venue swap quote plus ready-to-sign calldata",
          parameters: [
            {
              name: "tokenIn",
              in: "query",
              required: true,
              schema: { type: "string" },
              description: "ERC-20 address, or the string 'ETH' for native ether.",
            },
            {
              name: "tokenOut",
              in: "query",
              required: true,
              schema: { type: "string" },
              description: "ERC-20 address, or the string 'ETH' for native ether.",
            },
            {
              name: "amountIn",
              in: "query",
              required: true,
              schema: { type: "string" },
              description:
                "Gross input amount in raw base units (the 25 bps house fee is taken from this).",
            },
            {
              name: "recipient",
              in: "query",
              required: false,
              schema: { type: "string" },
              description:
                "Address receiving tokenOut. Required to get the unsigned tx; omit for quote-only.",
            },
            {
              name: "slippageBps",
              in: "query",
              required: false,
              schema: { type: "integer", default: 50, minimum: 0, maximum: 5000 },
            },
            {
              name: "venueId",
              in: "query",
              required: false,
              schema: { type: "integer" },
              description: "Pin a specific venue instead of best-price routing.",
            },
          ],
          responses: {
            "200": {
              description: "Quote (and tx when recipient given).",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/QuoteResponse" },
                },
              },
            },
            "400": { description: "Invalid parameters." },
            "404": { description: "No liquidity route found." },
            "503": { description: "Contracts not deployed / configured yet." },
          },
        },
      },
      "/api/v1/tokens": {
        get: {
          operationId: "getTokens",
          summary: "Curated token defaults, protocol addresses, live pair count",
          responses: { "200": { description: "Token list and addresses." } },
        },
      },
      "/api/v1/leaderboard": {
        get: {
          operationId: "getLeaderboard",
          summary: "Swap leaderboard aggregated from on-chain SwapWithFee events",
          responses: { "200": { description: "Ranked wallets." } },
        },
      },
    },
    components: {
      schemas: {
        QuoteResponse: {
          type: "object",
          properties: {
            chainId: { type: "integer" },
            router: { type: "string" },
            quote: {
              type: "object",
              properties: {
                venueId: { type: "integer" },
                venueName: { type: "string" },
                path: { type: "array", items: { type: "string" } },
                amountIn: { type: "string" },
                houseFee: { type: "string" },
                houseFeeBps: { type: "integer" },
                netAmountIn: { type: "string" },
                amountOut: { type: "string" },
                minAmountOut: { type: "string" },
                slippageBps: { type: "integer" },
                deadline: { type: "string" },
                amounts: { type: "array", items: { type: "string" } },
              },
            },
            approval: {
              type: ["object", "null"],
              properties: {
                token: { type: "string" },
                spender: { type: "string" },
                minAllowance: { type: "string" },
              },
              description:
                "Non-null when tokenIn is an ERC-20: ensure allowance(token→spender) ≥ minAllowance before sending tx.",
            },
            tx: {
              type: ["object", "null"],
              properties: {
                chainId: { type: "integer" },
                to: { type: "string" },
                data: { type: "string" },
                value: { type: "string" },
                function: { type: "string" },
              },
              description: "Unsigned transaction. Sign and broadcast as-is.",
            },
          },
        },
      },
    },
  };
  return Response.json(spec);
}
