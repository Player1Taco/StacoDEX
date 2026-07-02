import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { isAddress, getAddress, formatUnits } from "viem";
import { usePublicClient } from "wagmi";
import { factoryAbi, pairAbi, erc20Abi } from "@/lib/abis";
import {
  FACTORY,
  WETH,
  DEPLOYED,
  EXPLORER_URL,
  ZERO,
} from "@/lib/addresses";
import { short } from "@/lib/format";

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

export default function TokenDetail() {
  const { address: addrParam } = useParams<{ address: string }>();
  const client = usePublicClient();
  const [token, setToken] = useState<TokenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!addrParam || !isAddress(addrParam) || !client) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    let stale = false;
    const addr = getAddress(addrParam);

    (async () => {
      try {
        const [name, symbol, decimals, totalSupply] =
          await Promise.all([
            client
              .readContract({
                address: addr,
                abi: erc20Abi,
                functionName: "name",
              })
              .catch(() => "Unknown"),
            client
              .readContract({
                address: addr,
                abi: erc20Abi,
                functionName: "symbol",
              })
              .catch(() => "???"),
            client
              .readContract({
                address: addr,
                abi: erc20Abi,
                functionName: "decimals",
              })
              .catch(() => 18),
            client
              .readContract({
                address: addr,
                abi: erc20Abi,
                functionName: "totalSupply",
              })
              .catch(() => 0n),
          ]);

        let wethPair: `0x${string}` | null = null;
        let reserveToken = 0n;
        let reserveWeth = 0n;

        if (
          DEPLOYED &&
          FACTORY !== ZERO &&
          addr.toLowerCase() !== WETH.toLowerCase()
        ) {
          try {
            const pair = (await client.readContract({
              address: FACTORY,
              abi: factoryAbi,
              functionName: "getPair",
              args: [addr, WETH],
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
              const tokenIs0 =
                token0.toLowerCase() === addr.toLowerCase();
              reserveToken = tokenIs0 ? r0 : r1;
              reserveWeth = tokenIs0 ? r1 : r0;
            }
          } catch {
            /* no pool */
          }
        }

        if (!stale) {
          setToken({
            address: addr,
            name: String(name),
            symbol: String(symbol),
            decimals: Number(decimals),
            totalSupply: totalSupply as bigint,
            wethPair,
            reserveToken,
            reserveWeth,
          });
        }
      } catch {
        if (!stale) setNotFound(true);
      } finally {
        if (!stale) setLoading(false);
      }
    })();

    return () => {
      stale = true;
    };
  }, [addrParam, client]);

  if (loading) {
    return (
      <div
        className="container"
        style={{ paddingTop: 40, paddingBottom: 64 }}
      >
        <div style={{ maxWidth: 720, margin: "0 auto" }}>
          <div
            className="skeleton"
            style={{ height: 40, width: 300, marginBottom: 16 }}
          />
          <div
            className="skeleton"
            style={{ height: 20, width: "100%", marginBottom: 12 }}
          />
          <div className="panel">
            <div
              className="skeleton"
              style={{ height: 200, width: "100%" }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !token) {
    return (
      <div
        className="container"
        style={{ paddingTop: 40, paddingBottom: 64 }}
      >
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          <h1>Token not found</h1>
          <div className="notice warn" style={{ marginTop: 16 }}>
            That doesn't look like a valid ERC-20 address on Robinhood Chain —
            or the RPC couldn't read it. Double-check on{" "}
            <a href={EXPLORER_URL} target="_blank" rel="noreferrer">
              Blockscout
            </a>
            .
          </div>
          <Link
            to="/tokens"
            className="btn btn-ghost"
            style={{ marginTop: 16 }}
          >
            &#8592; All tokens
          </Link>
        </div>
      </div>
    );
  }

  const priceInWeth =
    token.reserveToken > 0n && token.reserveWeth > 0n
      ? Number(formatUnits(token.reserveWeth, 18)) /
        Number(formatUnits(token.reserveToken, token.decimals))
      : null;

  return (
    <div
      className="container"
      style={{ paddingTop: 40, paddingBottom: 64 }}
    >
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <h1 style={{ marginBottom: 0 }}>
            {token.symbol}{" "}
            <span className="accent">· {token.name}</span>
          </h1>
          <span className="tag">{token.decimals} decimals</span>
        </div>
        <p
          className="mono"
          style={{
            color: "var(--faint)",
            margin: "10px 0 24px",
            fontSize: 13,
          }}
        >
          <a
            href={`${EXPLORER_URL}/token/${token.address}`}
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--muted)" }}
          >
            {token.address}
          </a>
        </p>

        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">
            ON-CHAIN READS · LIVE FROM RPC
          </div>
          <table className="table">
            <tbody>
              <tr>
                <td>Total supply</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {Number(
                    formatUnits(token.totalSupply, token.decimals)
                  ).toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  })}{" "}
                  {token.symbol}
                </td>
              </tr>
              <tr>
                <td>{token.symbol}/WETH pool</td>
                <td
                  className="mono"
                  style={{ textAlign: "right" }}
                >
                  {token.wethPair ? (
                    <a
                      href={`${EXPLORER_URL}/address/${token.wethPair}`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--cream)" }}
                    >
                      {short(token.wethPair)}
                    </a>
                  ) : (
                    "— none yet"
                  )}
                </td>
              </tr>
              {token.wethPair && (
                <>
                  <tr>
                    <td>Pool reserves</td>
                    <td
                      className="mono"
                      style={{ textAlign: "right" }}
                    >
                      {Number(
                        formatUnits(
                          token.reserveToken,
                          token.decimals
                        )
                      ).toLocaleString(undefined, {
                        maximumFractionDigits: 4,
                      })}{" "}
                      {token.symbol} /{" "}
                      {Number(
                        formatUnits(token.reserveWeth, 18)
                      ).toLocaleString(undefined, {
                        maximumFractionDigits: 4,
                      })}{" "}
                      WETH
                    </td>
                  </tr>
                  {priceInWeth !== null && (
                    <tr>
                      <td>Spot (mid, pre-fee)</td>
                      <td
                        className="mono"
                        style={{ textAlign: "right" }}
                      >
                        1 {token.symbol} ≈{" "}
                        {priceInWeth.toLocaleString(undefined, {
                          maximumSignificantDigits: 6,
                        })}{" "}
                        WETH
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            marginBottom: 20,
          }}
        >
          <Link className="btn btn-chili" to="/">
            Swap {token.symbol}
          </Link>
          <Link className="btn" to="/pool">
            {token.wethPair
              ? "Add liquidity"
              : "Seed the first pool"}
          </Link>
          <Link className="btn btn-ghost" to="/tokens">
            &#8592; All tokens
          </Link>
        </div>

        <div className="notice">
          Data is read live from Robinhood Chain RPC. StacoDEX doesn't verify,
          endorse, or audit tokens — a readable name and supply proves nothing
          about the team or the code. Check the contract on Blockscout before
          you size in.
        </div>
      </div>
    </div>
  );
}
