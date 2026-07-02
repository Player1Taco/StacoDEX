import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePublicClient } from "wagmi";
import { factoryAbi, pairAbi, erc20Abi } from "@/lib/abis";
import { DEFAULT_TOKENS } from "@/lib/tokens";
import {
  FACTORY,
  DEPLOYED,
  EXPLORER_URL,
  ZERO,
} from "@/lib/addresses";
import { short } from "@/lib/format";

type PairRow = {
  pair: `0x${string}`;
  token0: `0x${string}`;
  token1: `0x${string}`;
  symbol0: string;
  symbol1: string;
};

export default function Tokens() {
  const client = usePublicClient();
  const [pairs, setPairs] = useState<PairRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!client || !DEPLOYED || FACTORY === ZERO) {
      setLoading(false);
      return;
    }

    let stale = false;
    (async () => {
      try {
        const n = Number(
          await client.readContract({
            address: FACTORY,
            abi: factoryAbi,
            functionName: "allPairsLength",
          })
        );
        const count = Math.min(n, 50);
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
              client.readContract({
                address: pair,
                abi: pairAbi,
                functionName: "token0",
              }) as Promise<`0x${string}`>,
              client.readContract({
                address: pair,
                abi: pairAbi,
                functionName: "token1",
              }) as Promise<`0x${string}`>,
            ]);

            const [symbol0, symbol1] = await Promise.all([
              client
                .readContract({
                  address: token0,
                  abi: erc20Abi,
                  functionName: "symbol",
                })
                .catch(() => "???"),
              client
                .readContract({
                  address: token1,
                  abi: erc20Abi,
                  functionName: "symbol",
                })
                .catch(() => "???"),
            ]);

            rows.push({
              pair,
              token0,
              token1,
              symbol0: String(symbol0),
              symbol1: String(symbol1),
            });
          } catch {
            /* skip */
          }
        }
        if (!stale) setPairs(rows);
      } catch {
        /* factory read failed */
      } finally {
        if (!stale) setLoading(false);
      }
    })();

    return () => {
      stale = true;
    };
  }, [client]);

  const listed = DEFAULT_TOKENS.filter((t) => !t.isNative);

  return (
    <div
      className="container"
      style={{ paddingTop: 40, paddingBottom: 64 }}
    >
      <div style={{ maxWidth: 780, margin: "0 auto" }}>
        <h1 style={{ marginBottom: 6 }}>
          Tokens &amp; <span className="accent">Pools</span>
        </h1>
        <p
          style={{
            color: "var(--muted)",
            marginBottom: 24,
            fontSize: 15,
            marginTop: 0,
          }}
        >
          StacoDEX is permissionless: any ERC-20 on Robinhood Chain trades by
          address, and anyone can seed a pool at{" "}
          <Link to="/pool">/pool</Link>. Below: the curated defaults and every
          live pool on the factory.
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            HOUSE MENU · CURATED DEFAULTS
          </div>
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
                  <b>ETH</b>{" "}
                  <span style={{ color: "var(--faint)" }}>
                    Ether (native)
                  </span>
                </td>
                <td className="mono">—</td>
                <td style={{ textAlign: "right" }}>
                  <Link className="btn btn-ghost" to="/">
                    Swap
                  </Link>
                </td>
              </tr>
              {listed.map((t) => (
                <tr key={t.address}>
                  <td>
                    <b>{t.symbol}</b>{" "}
                    <span style={{ color: "var(--faint)" }}>
                      {t.name}
                    </span>
                  </td>
                  <td className="mono">
                    <Link
                      to={`/tokens/${t.address}`}
                      style={{ color: "var(--cream)" }}
                    >
                      {short(t.address as string)}
                    </Link>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link
                      className="btn btn-ghost"
                      to={`/tokens/${t.address}`}
                    >
                      Details
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            LIVE POOLS · STACO FACTORY
          </div>
          {loading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="skeleton"
                  style={{ height: 44, width: "100%" }}
                />
              ))}
            </div>
          ) : pairs.length === 0 ? (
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
          <b>Why no Stock Tokens?</b> Robinhood Chain's tokenized equities
          implement ERC-8056 corporate-action multipliers: a split or dividend
          reprices raw balances discontinuously, which lets arbitrageurs drain
          constant-product pools at every corporate action. They belong on RFQ
          venues, not xy=k AMMs — so they're not on the default menu. You can
          still import any address you choose; the risk sits with you.
        </div>
      </div>
    </div>
  );
}
