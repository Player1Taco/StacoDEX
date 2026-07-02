"use client";

import { useEffect, useState } from "react";
import { EXPLORER_URL } from "@/lib/addresses";
import { short } from "@/lib/format";

type Row = { address: string; swaps: number; volumeWeth: string; lastBlock: number };
type Board = {
  updatedAt: string | null;
  fromBlock: number;
  toBlock: number;
  totalSwaps: number;
  rows: Row[];
};

function tier(rank: number): { label: string; emoji: string } {
  if (rank === 1) return { label: "EL JEFE", emoji: "👑" };
  if (rank <= 3) return { label: "GRANDE", emoji: "🔥" };
  if (rank <= 10) return { label: "COMBO PLATE", emoji: "🌮🌮" };
  return { label: "STREET TACO", emoji: "🌮" };
}

export default function LeaderboardPage() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/v1/leaderboard")
      .then((r) => r.json())
      .then(setBoard)
      .catch(() => setError(true));
  }, []);

  return (
    <div className="container" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          The Degen <span className="accent">Menu</span>
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: 24, fontSize: 15 }}>
          Every swap through the router emits an on-chain <span className="kbd">SwapWithFee</span>{" "}
          receipt. This board ranks wallets by swap count and WETH-leg volume — no points, no
          token, no farming meta. Just who actually eats here.
        </p>

        <div className="panel">
          <div className="panel-title">
            HOUSE LEADERBOARD
            {board?.updatedAt ? (
              <span style={{ float: "right", letterSpacing: 0 }}>
                as of block {board.toBlock.toLocaleString()} ·{" "}
                {new Date(board.updatedAt).toLocaleString()}
              </span>
            ) : null}
          </div>

          {error && (
            <div className="notice warn">Couldn&apos;t load the board. Refresh to retry.</div>
          )}

          {board && board.rows.length === 0 && !error && (
            <div className="notice">
              🫔 Kitchen just opened — no orders on the books yet. The indexer (
              <span className="kbd">ops/indexer</span>) rebuilds this file from chain events;
              once swaps land on mainnet the first plates show up here.
            </div>
          )}

          {board && board.rows.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 56 }}>#</th>
                  <th>Wallet</th>
                  <th>Rank</th>
                  <th style={{ textAlign: "right" }}>Swaps</th>
                  <th style={{ textAlign: "right" }}>Vol (WETH leg)</th>
                </tr>
              </thead>
              <tbody>
                {board.rows.map((r, i) => {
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
                        <span className={`tag${i === 0 ? " gold" : ""}`}>
                          {t.emoji} {t.label}
                        </span>
                      </td>
                      <td className="mono" style={{ textAlign: "right" }}>
                        {r.swaps.toLocaleString()}
                      </td>
                      <td className="mono" style={{ textAlign: "right" }}>
                        {Number(r.volumeWeth).toLocaleString(undefined, {
                          maximumFractionDigits: 4,
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="notice" style={{ marginTop: 16 }}>
          Volume counts the WETH side of each swap where one exists (direct or via-WETH
          routes); pure token↔token exotic pairs count toward swap count only. Ranks are
          cosmetic — nothing here confers rewards, allocation, or expectation of profit.
        </div>
      </div>
    </div>
  );
}
