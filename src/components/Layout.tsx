import { Link } from "react-router-dom";
import { Nav } from "./Nav";

const TICKER_TEXT =
  "STACODEX \u00B7 ROBINHOOD CHAIN MAINNET \u00B7 CHAIN ID 4663 \u00B7 25 BPS HOUSE SALSA \u00B7 100MS BLOCKS \u00B7 PERMISSIONLESS POOLS \u00B7 AGENT-READY API AT /AGENTS \u00B7 STOCKS & TACOS \u00B7 ";

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {Array.from({ length: 4 }).map((_, i) => (
            <span key={i}>
              {TICKER_TEXT.split("25 BPS HOUSE SALSA").map((part, j) =>
                j === 0 ? (
                  <span key={j}>{part}</span>
                ) : (
                  <span key={j}>
                    <b>25 BPS HOUSE SALSA</b>
                    {part}
                  </span>
                )
              )}
            </span>
          ))}
        </div>
      </div>

      <Nav />

      <main style={{ flex: 1 }}>{children}</main>

      <footer className="footer">
        <div className="container">
          <div>
            <b style={{ color: "var(--cream)" }}>StacoDEX</b> — cooked fresh on
            Robinhood Chain. Not affiliated with Robinhood Markets, Inc.
          </div>
          <div>
            <Link to="/agents">For agents</Link> ·{" "}
            <Link to="/tokens">Tokens</Link> ·{" "}
            <Link to="/leaderboard">Leaderboard</Link>
          </div>
          <div style={{ width: "100%", fontSize: 12, marginTop: 8 }}>
            Trading involves risk, including total loss. Smart contracts are immutable
            and unaudited unless stated otherwise. Nothing here is investment advice.
            Do your own research.
          </div>
        </div>
      </footer>
    </>
  );
}
