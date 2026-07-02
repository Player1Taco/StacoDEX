import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "./providers";
import { Nav } from "@/components/Nav";
import { SITE_URL } from "@/lib/addresses";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "StacoDEX — Stocks & Tacos on Robinhood Chain",
    template: "%s · StacoDEX",
  },
  description:
    "StacoDEX is the degen DEX on Robinhood Chain: Uniswap V2-style AMM swaps with a transparent 0.25% house fee, permissionless pools, a swap leaderboard, and a first-class API for AI agents.",
  keywords: [
    "StacoDEX",
    "Robinhood Chain",
    "DEX",
    "swap",
    "AMM",
    "Uniswap V2",
    "DeFi",
    "Arbitrum Orbit",
    "AI agent DEX",
  ],
  openGraph: {
    title: "StacoDEX — Stocks & Tacos on Robinhood Chain",
    description:
      "Swap on Robinhood Chain. 0.25% house salsa, 100ms blocks, agent-ready API. Order up. 🌮",
    url: SITE_URL,
    siteName: "StacoDEX",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "StacoDEX — Stocks & Tacos on Robinhood Chain",
    description: "The degen DEX on Robinhood Chain. 25 bps house salsa. Order up. 🌮",
  },
};

const TICKER =
  "STACODEX · ROBINHOOD CHAIN MAINNET · CHAIN ID 4663 · <b>25 BPS HOUSE SALSA</b> · 100MS BLOCKS · PERMISSIONLESS POOLS · AGENT-READY API AT /AGENTS · STOCKS & TACOS · ";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Outfit:wght@400;500;600&family=JetBrains+Mono:wght@400;500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <Providers>
          <div className="ticker" aria-hidden="true">
            <div
              className="ticker-track"
              dangerouslySetInnerHTML={{ __html: TICKER.repeat(4) }}
            />
          </div>
          <Nav />
          <main>{children}</main>
          <footer className="footer">
            <div className="container">
              <div>
                🌮 <b style={{ color: "var(--cream)" }}>StacoDEX</b> — cooked fresh on
                Robinhood Chain. Not affiliated with Robinhood Markets, Inc.
              </div>
              <div>
                <a href="/agents">For agents</a> · <a href="/llms.txt">llms.txt</a> ·{" "}
                <a href="/openapi.json">API spec</a> · <a href="/tokenlist.json">Token list</a>
              </div>
              <div style={{ width: "100%", fontSize: 12, marginTop: 8 }}>
                Trading involves risk, including total loss. Smart contracts are immutable
                and unaudited unless stated otherwise. Nothing here is investment advice.
                Do your own research.
              </div>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
