import { useEffect, useMemo, useState } from "react";
import { erc20Abi as viemErc20Abi, maxUint256 } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useWriteContract,
} from "wagmi";
import { TokenSelect } from "@/components/TokenSelect";
import { factoryAbi, pairAbi, routerAbi } from "@/lib/abis";
import {
  DEPLOYED,
  FACTORY,
  ROUTER,
  ZERO,
  EXPLORER_URL,
} from "@/lib/addresses";
import {
  DEFAULT_TOKENS,
  NATIVE_ETH,
  TokenInfo,
  pathAddress,
} from "@/lib/tokens";
import { deadlineFromNow, fmt, parseAmount } from "@/lib/format";

type Mode = "add" | "remove";

export default function Pool() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();

  const [mode, setMode] = useState<Mode>("add");
  const [tokenA, setTokenA] = useState<TokenInfo>(NATIVE_ETH);
  const [tokenB, setTokenB] = useState<TokenInfo>(
    DEFAULT_TOKENS.find((t) => !t.isNative) ?? DEFAULT_TOKENS[1]
  );
  const [amtA, setAmtA] = useState("");
  const [amtB, setAmtB] = useState("");
  const [pct, setPct] = useState(50);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{
    kind: "ok" | "warn";
    text: string;
    hash?: string;
  } | null>(null);

  const addrA = pathAddress(tokenA);
  const addrB = pathAddress(tokenB);

  const pairRead = useReadContract({
    address: FACTORY,
    abi: factoryAbi,
    functionName: "getPair",
    args: [addrA, addrB],
    query: {
      enabled:
        DEPLOYED && addrA.toLowerCase() !== addrB.toLowerCase(),
    },
  });
  const pair =
    (pairRead.data as `0x${string}` | undefined) ?? ZERO;
  const pairExists = pair !== ZERO;

  const [reserves, setReserves] = useState<[bigint, bigint] | null>(
    null
  );
  useEffect(() => {
    let stale = false;
    setReserves(null);
    if (!client || !DEPLOYED || !pairExists) return;
    client
      .readContract({
        address: ROUTER,
        abi: routerAbi,
        functionName: "getReserves",
        args: [0, addrA, addrB],
      })
      .then((r: any) => {
        if (!stale) setReserves([r[0] as bigint, r[1] as bigint]);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [client, pairExists, addrA, addrB, msg]);

  const parsedA = useMemo(
    () => parseAmount(amtA, tokenA.decimals),
    [amtA, tokenA.decimals]
  );
  useEffect(() => {
    if (mode !== "add") return;
    if (!reserves || reserves[0] === 0n || parsedA === null) return;
    const b = (parsedA * reserves[1]) / reserves[0];
    setAmtB((Number(b) / 10 ** tokenB.decimals).toString());
  }, [parsedA, reserves, mode, tokenB.decimals]);
  const parsedB = useMemo(
    () => parseAmount(amtB, tokenB.decimals),
    [amtB, tokenB.decimals]
  );

  const lpBal = useReadContract({
    address: pairExists ? pair : undefined,
    abi: pairAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address && pairExists },
  });
  const lpAllowance = useReadContract({
    address: pairExists ? pair : undefined,
    abi: pairAbi,
    functionName: "allowance",
    args: address ? [address, ROUTER] : undefined,
    query: { enabled: !!address && pairExists },
  });

  async function ensureAllowance(token: TokenInfo, amount: bigint) {
    if (token.isNative) return;
    const current = (await client!.readContract({
      address: token.address as `0x${string}`,
      abi: viemErc20Abi,
      functionName: "allowance",
      args: [address!, ROUTER],
    })) as bigint;
    if (current >= amount) return;
    const hash = await writeContractAsync({
      address: token.address as `0x${string}`,
      abi: viemErc20Abi,
      functionName: "approve",
      args: [ROUTER, maxUint256],
    });
    await client!.waitForTransactionReceipt({ hash });
  }

  async function doAdd() {
    if (!address || parsedA === null || parsedB === null) return;
    setBusy(true);
    setMsg(null);
    try {
      await ensureAllowance(tokenA, parsedA);
      await ensureAllowance(tokenB, parsedB);
      const deadline = deadlineFromNow(20);
      const minA = pairExists ? (parsedA * 99n) / 100n : 0n;
      const minB = pairExists ? (parsedB * 99n) / 100n : 0n;
      let hash: `0x${string}`;
      if (tokenA.isNative || tokenB.isNative) {
        const tok = tokenA.isNative ? tokenB : tokenA;
        const tokAmt = tokenA.isNative ? parsedB : parsedA;
        const ethAmt = tokenA.isNative ? parsedA : parsedB;
        const tokMin = tokenA.isNative ? minB : minA;
        const ethMin = tokenA.isNative ? minA : minB;
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "addLiquidityETH",
          args: [
            tok.address as `0x${string}`,
            tokAmt,
            tokMin,
            ethMin,
            address,
            deadline,
          ],
          value: ethAmt,
        });
      } else {
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "addLiquidity",
          args: [
            addrA,
            addrB,
            parsedA,
            parsedB,
            minA,
            minB,
            address,
            deadline,
          ],
        });
      }
      await client!.waitForTransactionReceipt({ hash });
      setMsg({
        kind: "ok",
        text: "Liquidity added. Pool is simmering.",
        hash,
      });
      setAmtA("");
      setAmtB("");
      pairRead.refetch();
      lpBal.refetch();
    } catch (e: any) {
      setMsg({
        kind: "warn",
        text: e?.shortMessage || "Add liquidity failed",
      });
    } finally {
      setBusy(false);
    }
  }

  async function doRemove() {
    if (!address || !pairExists) return;
    const bal = lpBal.data as bigint | undefined;
    if (!bal || bal === 0n) return;
    const liquidity = (bal * BigInt(pct)) / 100n;
    if (liquidity === 0n) return;
    setBusy(true);
    setMsg(null);
    try {
      const currentAllow =
        (lpAllowance.data as bigint | undefined) ?? 0n;
      if (currentAllow < liquidity) {
        const h = await writeContractAsync({
          address: pair,
          abi: pairAbi,
          functionName: "approve",
          args: [ROUTER, maxUint256],
        });
        await client!.waitForTransactionReceipt({ hash: h });
      }
      const deadline = deadlineFromNow(20);
      let hash: `0x${string}`;
      if (tokenA.isNative || tokenB.isNative) {
        const tok = tokenA.isNative ? tokenB : tokenA;
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "removeLiquidityETH",
          args: [
            tok.address as `0x${string}`,
            liquidity,
            0n,
            0n,
            address,
            deadline,
          ],
        });
      } else {
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "removeLiquidity",
          args: [addrA, addrB, liquidity, 0n, 0n, address, deadline],
        });
      }
      await client!.waitForTransactionReceipt({ hash });
      setMsg({ kind: "ok", text: "Liquidity removed.", hash });
      lpBal.refetch();
    } catch (e: any) {
      setMsg({
        kind: "warn",
        text: e?.shortMessage || "Remove failed",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="container-narrow"
      style={{ paddingTop: 40, paddingBottom: 40 }}
    >
      <h1 style={{ fontSize: 32, marginBottom: 6 }}>
        Pools{" "}
        <span style={{ color: "var(--gold)" }}>· the kitchen</span>
      </h1>
      <p style={{ color: "var(--muted)", marginTop: 0, marginBottom: 20 }}>
        Seed pairs on the StacoDEX AMM. LP actions carry no router fee — LPs
        earn the classic 0.30% pool fee on every trade. Adding/removing
        liquidity uses venue 0 only.
      </p>

      <div
        className="panel"
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="btn-ghost btn"
            style={{
              borderColor:
                mode === "add" ? "var(--gold)" : undefined,
              color: mode === "add" ? "var(--gold)" : undefined,
            }}
            onClick={() => setMode("add")}
          >
            Add
          </button>
          <button
            className="btn-ghost btn"
            style={{
              borderColor:
                mode === "remove" ? "var(--gold)" : undefined,
              color: mode === "remove" ? "var(--gold)" : undefined,
            }}
            onClick={() => setMode("remove")}
          >
            Remove
          </button>
        </div>

        <div
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <TokenSelect
            value={tokenA}
            exclude={tokenB}
            onChange={setTokenA}
          />
          <span style={{ color: "var(--faint)" }}>/</span>
          <TokenSelect
            value={tokenB}
            exclude={tokenA}
            onChange={setTokenB}
          />
          <span className="tag" style={{ marginLeft: "auto" }}>
            {pairExists
              ? "pool live"
              : "no pool yet — you set the first price"}
          </span>
        </div>

        {mode === "add" ? (
          <>
            <div className="amt-row">
              <div className="amt-label">
                <span>{tokenA.symbol} amount</span>
              </div>
              <input
                className="amt-input"
                inputMode="decimal"
                placeholder="0.0"
                value={amtA}
                onChange={(e) =>
                  setAmtA(e.target.value.replace(/[^0-9.]/g, ""))
                }
              />
            </div>
            <div className="amt-row">
              <div className="amt-label">
                <span>
                  {tokenB.symbol} amount{" "}
                  {pairExists && reserves ? "(auto-ratio)" : ""}
                </span>
              </div>
              <input
                className="amt-input"
                inputMode="decimal"
                placeholder="0.0"
                value={amtB}
                onChange={(e) =>
                  setAmtB(e.target.value.replace(/[^0-9.]/g, ""))
                }
              />
            </div>
            {!isConnected ? (
              <div className="notice">
                Connect a wallet to add liquidity.
              </div>
            ) : (
              <button
                className="btn btn-block"
                disabled={
                  busy ||
                  parsedA === null ||
                  parsedB === null ||
                  !DEPLOYED
                }
                onClick={doAdd}
              >
                {busy
                  ? "Cooking..."
                  : pairExists
                  ? "Add liquidity"
                  : "Create pool & add"}
              </button>
            )}
          </>
        ) : (
          <>
            <div className="amt-row">
              <div className="amt-label">
                <span>Your LP balance</span>
                <span className="mono">
                  {fmt(lpBal.data as bigint | undefined, 18, 8)}{" "}
                  STACO-LP
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={pct}
                  onChange={(e) => setPct(Number(e.target.value))}
                  style={{ flex: 1, accentColor: "var(--gold)" }}
                />
                <span
                  className="mono"
                  style={{ width: 52, textAlign: "right" }}
                >
                  {pct}%
                </span>
              </div>
            </div>
            {!isConnected ? (
              <div className="notice">
                Connect a wallet to remove liquidity.
              </div>
            ) : (
              <button
                className="btn btn-chili btn-block"
                disabled={
                  busy ||
                  !pairExists ||
                  !(lpBal.data as bigint)
                }
                onClick={doRemove}
              >
                {busy ? "Working..." : `Remove ${pct}%`}
              </button>
            )}
          </>
        )}

        {msg && (
          <div className={`notice ${msg.kind}`}>
            {msg.text}{" "}
            {msg.hash && (
              <a
                href={`${EXPLORER_URL}/tx/${msg.hash}`}
                target="_blank"
                rel="noreferrer"
              >
                tx &#8599;
              </a>
            )}
          </div>
        )}
      </div>

      <div className="notice" style={{ marginTop: 16 }}>
        Heads-up on tokenized stocks: Robinhood Stock Tokens implement ERC-8056
        corporate-action multipliers, which reprice balances outside the pool's
        math. Constant-product LPs would be arbed at every corporate action, so
        we don't curate them for pools — they belong on RFQ venues.
      </div>
    </div>
  );
}
