import { Link } from "react-router-dom";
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

const NOT_SET = "0x0000000000000000000000000000000000000000";

function Code({ children }: { children: string }) {
  return (
    <pre
      className="codeblock"
    >
      {children}
    </pre>
  );
}

export default function Agents() {
  const curl = `# 1. Quote + unsigned calldata in one call
curl "${SITE_URL}/api/v1/quote?tokenIn=ETH\\
  &tokenOut=${WETH}\\
  &amountIn=1000000000000000000\\
  &recipient=0xYOUR_WALLET\\
  &slippageBps=50"

# Response (abridged):
# {
#   "quote": {
#     "venueId": 0,
#     "venueName": "StacoDEX",
#     "amountOut": "...",
#     "minAmountOut": "...",
#     "houseFee": "...",
#     "houseFeeBps": 25
#   },
#   "approval": null,
#   "tx": {
#     "chainId": ${CHAIN_ID},
#     "to": "${DEPLOYED ? ROUTER : "0xROUTER"}",
#     "data": "0x...",
#     "value": "1000000000000000000"
#   }
# }
#
# 2. If "approval" is non-null:
#    ensure allowance(token -> spender) >= minAllowance
# 3. Sign & broadcast "tx" as-is. Done.`;

  const mcp = `// packages/mcp — stdio MCP server (ships in this repo)
// claude_desktop_config.json / any MCP client:
{
  "mcpServers": {
    "stacodex": {
      "command": "node",
      "args": ["./packages/mcp/server.mjs"],
      "env": {
        "STACODEX_RPC_URL": "${RPC_URL}",
        "STACODEX_ROUTER": "${DEPLOYED ? ROUTER : "0x..."}",
        "STACODEX_FACTORY": "${FACTORY !== NOT_SET ? FACTORY : "0x..."}"
      }
    }
  }
}

// Tools exposed:
//   get_addresses   — contract addresses + chain info
//   get_tokens      — curated token list
//   get_quote       — price + route for a swap
//   build_swap_tx   — unsigned calldata ready to sign`;

  const direct = `// Direct contract integration (viem / ethers)
import { parseAbi } from "viem";

const router = "${DEPLOYED ? ROUTER : "0xROUTER_AFTER_DEPLOY"}";

const abi = parseAbi([
  "function quoteExactIn(uint16 venueId, uint256 amountIn, "
    + "address[] path) view returns "
    + "(uint256 feeAmount, uint256[] amounts)",
  "function swapExactTokensForTokens(uint256 amountIn, "
    + "uint256 amountOutMin, address[] path, "
    + "address to, uint256 deadline, uint16 venueId) "
    + "returns (uint256[] amounts)",
]);

// venueId 0 = StacoDEX pools
// venueId 1+ = owner-registered external V2 venues
// 25 bps house fee taken from amountIn BEFORE routing
// quoteExactIn already nets it out`;

  return (
    <div
      className="container"
      style={{ paddingTop: 40, paddingBottom: 64 }}
    >
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          For <span className="accent">Agents</span>
        </h1>
        <p
          style={{
            color: "var(--muted)",
            marginBottom: 8,
            fontSize: 15,
            marginTop: 0,
          }}
        >
          Robinhood Chain calls itself AI-native. Fine — here's a DEX built
          like it means that. One HTTP call returns a priced route{" "}
          <i>and</i> the unsigned transaction; you keep the keys, we never see
          them.
        </p>
        <p
          className="mono"
          style={{
            fontSize: 12,
            color: "var(--faint)",
            marginBottom: 24,
            marginTop: 0,
          }}
        >
          machine-readable:{" "}
          <Link to="/agents">llms.txt</Link> ·{" "}
          <Link to="/agents">openapi.json</Link> ·{" "}
          <Link to="/tokens">tokenlist</Link>
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            CHAIN &amp; CONTRACTS
          </div>
          <table className="table">
            <tbody>
              <tr>
                <td>Network</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  Robinhood Chain mainnet · chainId {CHAIN_ID}
                </td>
              </tr>
              <tr>
                <td>RPC</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {RPC_URL}
                </td>
              </tr>
              <tr>
                <td>Explorer</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  <a
                    href={EXPLORER_URL}
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: "var(--cream)" }}
                  >
                    {EXPLORER_URL.replace("https://", "")}
                  </a>
                </td>
              </tr>
              <tr>
                <td>StacoRouter</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {DEPLOYED ? ROUTER : "pending deploy"}
                </td>
              </tr>
              <tr>
                <td>StacoFactory</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {FACTORY !== NOT_SET
                    ? FACTORY
                    : "pending deploy"}
                </td>
              </tr>
              <tr>
                <td>WETH</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {WETH}
                </td>
              </tr>
              <tr>
                <td>Fee collector</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {FEE_COLLECTOR}
                </td>
              </tr>
              <tr>
                <td>House fee</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  25 bps (capped at 100 bps in code)
                </td>
              </tr>
              <tr>
                <td>Pool fee</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  30 bps (standard V2, to LPs)
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            PATH A · REST — QUOTE → CALLDATA → SIGN
          </div>
          <Code>{curl}</Code>
          <div className="notice" style={{ marginTop: 12 }}>
            Idempotent GET, no auth, no rate-key at launch.{" "}
            <span className="kbd">tokenIn=ETH</span> /{" "}
            <span className="kbd">tokenOut=ETH</span> handle native
            ether. Full schema in openapi.json.
          </div>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            PATH B · MCP SERVER
          </div>
          <Code>{mcp}</Code>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            PATH C · RAW CONTRACTS
          </div>
          <Code>{direct}</Code>
        </div>

        <div className="notice">
          <b>Safety contract we keep:</b> the API returns unsigned calldata
          only and the quoted{" "}
          <span className="kbd">minAmountOut</span> is enforced on-chain — a
          stale quote reverts instead of filling badly. The router cannot pull
          funds without an ERC-20 approval you set, the fee is capped at 1% in
          immutable code, and LP operations carry no house fee. Verify
          everything on{" "}
          <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
            Blockscout
          </a>{" "}
          — don't trust a web page, including this one.
        </div>
      </div>
    </div>
  );
}
