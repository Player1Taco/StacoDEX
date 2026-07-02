import type { Metadata } from "next";
import {
  ROUTER,
  FACTORY,
  WETH,
  FEE_COLLECTOR,
  DEPLOYED,
  EXPLORER_URL,
  SITE_URL,
} from "@/lib/addresses";
import { CHAIN_ID, RPC_URL } from "@/lib/chains";

export const metadata: Metadata = {
  title: "For AI Agents — integrate StacoDEX in one HTTP call",
  description:
    "Machine-readable integration guide for StacoDEX on Robinhood Chain: contract addresses, quote API with ready-to-sign calldata, MCP server, llms.txt, and OpenAPI spec.",
  alternates: { canonical: `${SITE_URL}/agents` },
};

const NOT_SET = "0x0000000000000000000000000000000000000000";

function Code({ children }: { children: string }) {
  return (
    <pre
      className="mono"
      style={{
        background: "var(--bg-deep, #0d0b08)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: "14px 16px",
        fontSize: 12.5,
        lineHeight: 1.65,
        overflowX: "auto",
        whiteSpace: "pre",
        color: "var(--cream)",
      }}
    >
      {children}
    </pre>
  );
}

export default function AgentsPage() {
  const curl = `# 1. Quote + unsigned calldata in one call (amounts are raw base units)
curl "${SITE_URL}/api/v1/quote?tokenIn=ETH&tokenOut=${WETH}&amountIn=1000000000000000000&recipient=0xYOUR_WALLET&slippageBps=50"

# Response (abridged):
# {
#   "quote": { "venueId": 0, "venueName": "StacoDEX", "amountOut": "...",
#              "minAmountOut": "...", "houseFee": "...", "houseFeeBps": 25 },
#   "approval": null,            # or { token, spender, minAllowance } for ERC-20 input
#   "tx": { "chainId": ${CHAIN_ID}, "to": "${DEPLOYED ? ROUTER : "0xROUTER"}",
#           "data": "0x...", "value": "1000000000000000000" }
# }
#
# 2. If "approval" is non-null: ensure allowance(token → spender) ≥ minAllowance.
# 3. Sign & broadcast "tx" as-is. Done.`;

  const mcp = `// packages/mcp — stdio MCP server (ships in this repo)
// claude_desktop_config.json / any MCP client:
{
  "mcpServers": {
    "stacodex": {
      "command": "node",
      "args": ["/path/to/stacodex/packages/mcp/server.mjs"],
      "env": {
        "STACODEX_RPC_URL": "${RPC_URL}",
        "STACODEX_ROUTER": "${DEPLOYED ? ROUTER : "0x...set after deploy"}",
        "STACODEX_FACTORY": "${FACTORY !== NOT_SET ? FACTORY : "0x...set after deploy"}"
      }
    }
  }
}
// Tools: get_addresses · get_tokens · get_quote · build_swap_tx
// build_swap_tx returns unsigned calldata — signing stays with YOUR key management.`;

  const direct = `// Direct contract integration (viem)
import { parseAbi } from "viem";
const router = "${DEPLOYED ? ROUTER : "0xROUTER_AFTER_DEPLOY"}";
const abi = parseAbi([
  "function quoteExactIn(uint16 venueId, uint256 amountIn, address[] path) view returns (uint256 feeAmount, uint256[] amounts)",
  "function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline, uint16 venueId) returns (uint256[] amounts)",
]);
// venueId 0 = StacoDEX pools. Owner registers external V2 venues (e.g. Uniswap
// on Robinhood Chain) under venueId 1+ — probe /api/v1/quote or router.venues(id).
// The 25 bps house fee is taken from amountIn BEFORE routing; quoteExactIn
// already nets it out, so amounts[last] is what you actually receive.`;

  return (
    <div className="container" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          For <span className="accent">Agents</span>
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: 8, fontSize: 15 }}>
          Robinhood Chain calls itself AI-native. Fine — here&apos;s a DEX built like it means
          that. One HTTP call returns a priced route <i>and</i> the unsigned transaction;
          you keep the keys, we never see them.
        </p>
        <p className="mono" style={{ fontSize: 12, color: "var(--faint)", marginBottom: 24 }}>
          machine-readable: <a href="/llms.txt">/llms.txt</a> · <a href="/llms-full.txt">/llms-full.txt</a> ·{" "}
          <a href="/openapi.json">/openapi.json</a> · <a href="/tokenlist.json">/tokenlist.json</a>
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">CHAIN &amp; CONTRACTS</div>
          <table className="table">
            <tbody>
              <tr>
                <td>Network</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  Robinhood Chain mainnet · chainId {CHAIN_ID}
                </td>
              </tr>
              <tr>
                <td>RPC</td>
                <td className="mono" style={{ textAlign: "right" }}>{RPC_URL}</td>
              </tr>
              <tr>
                <td>Explorer</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  <a href={EXPLORER_URL} target="_blank" rel="noreferrer" style={{ color: "var(--cream)" }}>
                    {EXPLORER_URL.replace("https://", "")}
                  </a>
                </td>
              </tr>
              <tr>
                <td>StacoRouter</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  {DEPLOYED ? ROUTER : "pending mainnet deploy"}
                </td>
              </tr>
              <tr>
                <td>StacoFactory</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  {FACTORY !== NOT_SET ? FACTORY : "pending mainnet deploy"}
                </td>
              </tr>
              <tr>
                <td>WETH</td>
                <td className="mono" style={{ textAlign: "right" }}>{WETH}</td>
              </tr>
              <tr>
                <td>Fee collector</td>
                <td className="mono" style={{ textAlign: "right" }}>{FEE_COLLECTOR}</td>
              </tr>
              <tr>
                <td>House fee</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  25 bps on input token (hard-capped at 100 bps in code)
                </td>
              </tr>
              <tr>
                <td>Pool fee</td>
                <td className="mono" style={{ textAlign: "right" }}>30 bps (standard V2, goes to LPs)</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">PATH A · REST — QUOTE ➜ CALLDATA ➜ SIGN</div>
          <Code>{curl}</Code>
          <div className="notice" style={{ marginTop: 12 }}>
            Idempotent GET, no auth, no rate-key at launch. <span className="kbd">tokenIn=ETH</span>{" "}
            /<span className="kbd">tokenOut=ETH</span> handle native ether (value-carrying tx /
            unwrap). Full schema in <a href="/openapi.json">openapi.json</a>.
          </div>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">PATH B · MCP SERVER</div>
          <Code>{mcp}</Code>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">PATH C · RAW CONTRACTS</div>
          <Code>{direct}</Code>
        </div>

        <div className="notice">
          <b>Safety contract we keep:</b> the API returns unsigned calldata only and the
          quoted <span className="kbd">minAmountOut</span> is enforced on-chain — a stale
          quote reverts instead of filling badly. The router cannot pull funds without an
          ERC-20 approval you set, the fee is capped at 1% in immutable code, and LP
          operations carry no house fee. Verify everything on{" "}
          <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
            Blockscout
          </a>{" "}
          — don&apos;t trust a web page, including this one.
        </div>
      </div>
    </div>
  );
}
