import type { Metadata } from "next";
import Link from "next/link";
import { serverClient } from "@/lib/serverClient";
import { factoryAbi, pairAbi } from "@/lib/abis";
import { DEFAULT_TOKENS } from "@/lib/tokens";
import { FACTORY, DEPLOYED, EXPLORER_URL, SITE_URL } from "@/lib/addresses";
import { short } from "@/lib/format";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Tokens on StacoDEX — trade any ERC-20 on Robinhood Chain",
  description:
    "Browse tokens and live liquidity pools on StacoDEX, the Uniswap V2-style DEX on Robinhood Chain. Permissionless listing: any ERC-20 is tradable by address.",
  alternates: { canonical: `${SITE_URL}/tokens` },
  openGraph: {
    title: "Tokens on StacoDEX",
    description: "Every ERC-20 on Robinhood Chain is tradable by address. Browse live pools.",
    url: `${SITE_URL}/tokens`,
  },
};

type PairRow = {
  pair: `0x${string}`;
  token0: `0x${string}`;
  token1: `0x${string}`;
  symbol0: string;
  symbol1: string;
};

const erc20MiniAbi = [
  {
    type: "function",
    name: "symbol",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "string" }],
  },
] as const;

async function loadPairs(): Promise<PairRow[]> {
  if (!DEPLOYED || FACTORY === "0x0000000000000000000000000000000000000000") return [];
  const client = serverClient();
  try {
    const n = Number(
      await client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "allPairsLength" })
    );
    const count = Math.min(n, 50); // first 50 pools; plenty at launch
    const rows: PairRow[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const pair = (await client.readContract({
          address: FACTORY,
          abi: factoryAbi,
          functionName: "allPairs",
          args: [BigInt(i)],
        })) as `0x${string}`;
        const [token0, token1] = await Promise.all([
          client.readContract({ address: pair, abi: pairAbi, functionName: "token0" }) as Promise<`0x${string}`>,
          client.readContract({ address: pair, abi: pairAbi, functionName: "token1" }) as Promise<`0x${string}`>,
        ]);
        const [symbol0, symbol1] = await Promise.all([
          client.readContract({ address: token0, abi: erc20MiniAbi, functionName: "symbol" }).catch(() => "???"),
          client.readContract({ address: token1, abi: erc20MiniAbi, functionName: "symbol" }).catch(() => "???"),
        ]);
        rows.push({ pair, token0, token1, symbol0: String(symbol0), symbol1: String(symbol1) });
      } catch {
        /* skip unreadable pair */
      }
    }
    return rows;
  } catch {
    return [];
  }
}

export default async function TokensPage() {
  const pairs = await loadPairs();
  const listed = DEFAULT_TOKENS.filter((t) => !t.isNative);

  return (
    <div className="container" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          Tokens &amp; <span className="accent">Pools</span>
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: 24, fontSize: 15 }}>
          StacoDEX is permissionless: any ERC-20 on Robinhood Chain trades by address, and
          anyone can seed a pool at <Link href="/pool">/pool</Link>. Below: the curated
          defaults and every live pool on the factory.
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">HOUSE MENU · CURATED DEFAULTS</div>
          <table className="table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Address</th>
                <th style={{ textAlign: "right" }}></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <b>ETH</b> <span style={{ color: "var(--faint)" }}>Ether (native)</span>
                </td>
                <td className="mono">—</td>
                <td style={{ textAlign: "right" }}>
                  <Link className="btn btn-ghost" href="/">
                    Swap
                  </Link>
                </td>
              </tr>
              {listed.map((t) => (
                <tr key={t.address}>
                  <td>
                    <b>{t.symbol}</b>{" "}
                    <span style={{ color: "var(--faint)" }}>{t.name}</span>
                  </td>
                  <td className="mono">
                    <Link href={`/tokens/${t.address}`} style={{ color: "var(--cream)" }}>
                      {short(t.address as string)}
                    </Link>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link className="btn btn-ghost" href={`/tokens/${t.address}`}>
                      Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">LIVE POOLS · STACO FACTORY</div>
          {pairs.length === 0 ? (
            <div className="notice">
              {DEPLOYED
                ? "No pools yet. Be the first cook — seed one at /pool."
                : "Contracts not deployed yet. Pool list goes live with mainnet."}
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Pool</th>
                  <th>Pair contract</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.pair}>
                    <td>
                      <b>
                        {p.symbol0}/{p.symbol1}
                      </b>
                    </td>
                    <td className="mono">
                      <a
                        href={`${EXPLORER_URL}/address/${p.pair}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: "var(--cream)" }}
                      >
                        {short(p.pair)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="notice">
          <b>Why no Stock Tokens?</b> Robinhood Chain&apos;s tokenized equities implement
          ERC-8056 corporate-action multipliers: a split or dividend reprices raw balances
          discontinuously, which lets arbitrageurs drain constant-product pools at every
          corporate action. They belong on RFQ venues, not xy=k AMMs — so they&apos;re not on
          the default menu. You can still import any address you choose; the risk sits with
          you.
        </div>
      </div>
    </div>
  );
}
