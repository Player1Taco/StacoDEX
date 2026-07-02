import type { Metadata } from "next";
import Link from "next/link";
import { isAddress, getAddress, formatUnits } from "viem";
import { serverClient } from "@/lib/serverClient";
import { factoryAbi, pairAbi } from "@/lib/abis";
import {
  FACTORY,
  WETH,
  DEPLOYED,
  EXPLORER_URL,
  SITE_URL,
  ZERO,
} from "@/lib/addresses";
import { short } from "@/lib/format";

export const revalidate = 60;

const erc20Abi = [
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
] as const;

type TokenData = {
  address: `0x${string}`;
  name: string;
  symbol: string;
  decimals: number;
  totalSupply: bigint;
  wethPair: `0x${string}` | null;
  reserveToken: bigint;
  reserveWeth: bigint;
};

async function loadToken(addrRaw: string): Promise<TokenData | null> {
  if (!isAddress(addrRaw)) return null;
  const address = getAddress(addrRaw);
  const client = serverClient();
  try {
    const [name, symbol, decimals, totalSupply] = await Promise.all([
      client.readContract({ address, abi: erc20Abi, functionName: "name" }).catch(() => "Unknown"),
      client.readContract({ address, abi: erc20Abi, functionName: "symbol" }).catch(() => "???"),
      client.readContract({ address, abi: erc20Abi, functionName: "decimals" }).catch(() => 18),
      client.readContract({ address, abi: erc20Abi, functionName: "totalSupply" }).catch(() => 0n),
    ]);

    let wethPair: `0x${string}` | null = null;
    let reserveToken = 0n;
    let reserveWeth = 0n;
    if (DEPLOYED && FACTORY !== ZERO && address.toLowerCase() !== WETH.toLowerCase()) {
      try {
        const pair = (await client.readContract({
          address: FACTORY,
          abi: factoryAbi,
          functionName: "getPair",
          args: [address, WETH],
        })) as `0x${string}`;
        if (pair !== ZERO) {
          wethPair = pair;
          const [r0, r1] = (await client.readContract({
            address: pair,
            abi: pairAbi,
            functionName: "getReserves",
          })) as readonly [bigint, bigint, number];
          const token0 = (await client.readContract({
            address: pair,
            abi: pairAbi,
            functionName: "token0",
          })) as `0x${string}`;
          const tokenIs0 = token0.toLowerCase() === address.toLowerCase();
          reserveToken = tokenIs0 ? r0 : r1;
          reserveWeth = tokenIs0 ? r1 : r0;
        }
      } catch {
        /* no pool */
      }
    }

    return {
      address,
      name: String(name),
      symbol: String(symbol),
      decimals: Number(decimals),
      totalSupply: totalSupply as bigint,
      wethPair,
      reserveToken,
      reserveWeth,
    };
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: { address: string };
}): Promise<Metadata> {
  const t = await loadToken(params.address);
  if (!t) {
    return { title: "Token not found", robots: { index: false } };
  }
  const title = `${t.symbol} (${t.name}) on StacoDEX — swap on Robinhood Chain`;
  const description = `Trade ${t.symbol} on StacoDEX, the Uniswap V2-style DEX on Robinhood Chain. ${
    t.wethPair
      ? `Live ${t.symbol}/WETH pool with on-chain reserves.`
      : `No ${t.symbol}/WETH pool yet — seed the first one and set the price.`
  } 0.25% transparent house fee, permissionless pools, agent-ready API.`;
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/tokens/${t.address}` },
    openGraph: { title, description, url: `${SITE_URL}/tokens/${t.address}` },
  };
}

export default async function TokenPage({ params }: { params: { address: string } }) {
  const t = await loadToken(params.address);

  if (!t) {
    return (
      <div className="container" style={{ paddingTop: 40, paddingBottom: 64 }}>
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          <h1>Token not found</h1>
          <div className="notice warn" style={{ marginTop: 16 }}>
            That doesn&apos;t look like a valid ERC-20 address on Robinhood Chain — or the RPC
            couldn&apos;t read it. Double-check on{" "}
            <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
              Blockscout
            </a>
            .
          </div>
        </div>
      </div>
    );
  }

  const priceInWeth =
    t.reserveToken > 0n && t.reserveWeth > 0n
      ? Number(formatUnits(t.reserveWeth, 18)) / Number(formatUnits(t.reserveToken, t.decimals))
      : null;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${t.symbol} on StacoDEX`,
    url: `${SITE_URL}/tokens/${t.address}`,
    description: `Trade ${t.symbol} (${t.name}) on StacoDEX, a Uniswap V2-style DEX on Robinhood Chain (chain ID 4663).`,
    isPartOf: { "@type": "WebSite", name: "StacoDEX", url: SITE_URL },
    about: {
      "@type": "Thing",
      name: t.name,
      identifier: t.address,
      description: `ERC-20 token ${t.symbol} on Robinhood Chain`,
    },
  };

  return (
    <div className="container" style={{ paddingTop: 40, paddingBottom: 64 }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <h1 style={{ marginBottom: 0 }}>
            {t.symbol} <span className="accent">· {t.name}</span>
          </h1>
          <span className="tag">{t.decimals} decimals</span>
        </div>
        <p className="mono" style={{ color: "var(--faint)", margin: "10px 0 24px", fontSize: 13 }}>
          <a href={`${EXPLORER_URL}/token/${t.address}`} target="_blank" rel="noreferrer" style={{ color: "var(--muted)" }}>
            {t.address}
          </a>
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">ON-CHAIN READS · LIVE FROM RPC</div>
          <table className="table">
            <tbody>
              <tr>
                <td>Total supply</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  {Number(formatUnits(t.totalSupply, t.decimals)).toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  })}{" "}
                  {t.symbol}
                </td>
              </tr>
              <tr>
                <td>{t.symbol}/WETH pool</td>
                <td className="mono" style={{ textAlign: "right" }}>
                  {t.wethPair ? (
                    <a href={`${EXPLORER_URL}/address/${t.wethPair}`} target="_blank" rel="noreferrer" style={{ color: "var(--cream)" }}>
                      {short(t.wethPair)}
                    </a>
                  ) : (
                    "— none yet"
                  )}
                </td>
              </tr>
              {t.wethPair && (
                <>
                  <tr>
                    <td>Pool reserves</td>
                    <td className="mono" style={{ textAlign: "right" }}>
                      {Number(formatUnits(t.reserveToken, t.decimals)).toLocaleString(undefined, { maximumFractionDigits: 4 })}{" "}
                      {t.symbol} / {Number(formatUnits(t.reserveWeth, 18)).toLocaleString(undefined, { maximumFractionDigits: 4 })} WETH
                    </td>
                  </tr>
                  {priceInWeth !== null && (
                    <tr>
                      <td>Spot (mid, pre-fee)</td>
                      <td className="mono" style={{ textAlign: "right" }}>
                        1 {t.symbol} ≈ {priceInWeth.toLocaleString(undefined, { maximumSignificantDigits: 6 })} WETH
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
          <Link className="btn btn-chili" href="/">
            Swap {t.symbol}
          </Link>
          <Link className="btn" href="/pool">
            {t.wethPair ? "Add liquidity" : "Seed the first pool"}
          </Link>
          <Link className="btn btn-ghost" href="/tokens">
            ← All tokens
          </Link>
        </div>

        <div className="notice">
          Data is read live from Robinhood Chain RPC and cached ~60s. StacoDEX doesn&apos;t
          verify, endorse, or audit tokens — a readable name and supply proves nothing about
          the team or the code. Check the contract on Blockscout before you size in.
        </div>
      </div>
    </div>
  );
}
