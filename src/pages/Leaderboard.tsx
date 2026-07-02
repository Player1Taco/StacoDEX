import { useState } from "react";
import { EXPLORER_URL } from "@/lib/addresses";
import { short } from "@/lib/format";

type Row = {
  address: string;
  swaps: number;
  volumeWeth: string;
  lastBlock: number;
};

function tier(rank: number): { label: string; cls: string } {
  if (rank === 1) return { label: "EL JEFE", cls: "gold" };
  if (rank <= 3) return { label: "GRANDE", cls: "gold" };
  if (rank <= 10) return { label: "COMBO PLATE", cls: "" };
  return { label: "STREET TACO", cls: "" };
}

// The indexer (ops/indexer) rebuilds this from SwapWithFee events.
// Pre-mainnet: show the empty state with explanation.
const MOCK_ROWS: Row[] = [];

export default function Leaderboard() {
  const [rows] = useState<Row[]>(MOCK_ROWS);

  return (
    <div
      className="container"
      style={{ paddingTop: 40, paddingBottom: 64 }}
    >
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          The Degen <span className="accent">Menu</span>
        </h1>
        <p
          style={{
            color: "var(--muted)",
            marginBottom: 24,
            fontSize: 15,
            marginTop: 0,
          }}
        >
          Every swap through the router emits an on-chain{" "}
          <span className="kbd">SwapWithFee</span> receipt. This board ranks
          wallets by swap count and WETH-leg volume — no points, no token, no
          farming meta. Just who actually eats here.
        </p>

        <div className="panel">
          <div className="panel-title">HOUSE LEADERBOARD</div>

          {rows.length === 0 ? (
            <div className="notice">
              Kitchen just opened — no orders on the books yet. The indexer (
              <span className="kbd">ops/indexer</span>) rebuilds this from
              chain events; once swaps land on mainnet the first plates show up
              here.
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th>Wallet</th>
                  <th>Rank</th>
                  <th style={{ textAlign: "right" }}>Swaps</th>
                  <th style={{ textAlign: "right" }}>
                    Vol (WETH leg)
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const t = tier(i + 1);
                  return (
                    <tr key={r.address}>
                      <td className="rank">{i + 1}</td>
                      <td>
                        <a
                          className="mono"
                          href={`${EXPLORER_URL}/address/${r.address}`}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "var(--cream)" }}
                        >
                          {short(r.address)}
                        </a>
                      </td>
                      <td>
                        <span
                          className={`tag ${t.cls}`}
                        >
                          {t.label}
                        </span>
                      </td>
                      <td
                        className="mono"
                        style={{ textAlign: "right" }}
                      >
                        {r.swaps.toLocaleString()}
                      </td>
                      <td
                        className="mono"
                        style={{ textAlign: "right" }}
                      >
                        {Number(r.volumeWeth).toLocaleString(
                          undefined,
                          { maximumFractionDigits: 4 }
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="notice" style={{ marginTop: 16 }}>
          Volume counts the WETH side of each swap where one exists (direct or
          via-WETH routes); pure token-to-token exotic pairs count toward swap count
          only. Ranks are cosmetic — nothing here confers rewards, allocation, or
          expectation of profit.
        </div>
      </div>
    </div>
  );
}
