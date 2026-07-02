import { useEffect, useMemo, useState } from "react";
import { erc20Abi as viemErc20Abi, maxUint256 } from "viem";
import {
  useAccount,
  useBalance,
  usePublicClient,
  useReadContract,
  useWriteContract,
} from "wagmi";
import { TokenSelect } from "./TokenSelect";
import { routerAbi } from "@/lib/abis";
import { ROUTER, EXPLORER_URL, DEPLOYED } from "@/lib/addresses";
import { DEFAULT_TOKENS, NATIVE_ETH, TokenInfo, pathAddress, sameToken } from "@/lib/tokens";
import { bestQuoteExactIn, Quote } from "@/lib/quote";
import { applySlippage, deadlineFromNow, fmt, parseAmount } from "@/lib/format";

type TxState = "idle" | "approving" | "swapping" | "done" | "error";

export function SwapCard() {
  const { address, isConnected } = useAccount();
  const client = usePublicClient();
  const { writeContractAsync } = useWriteContract();

  const [tokenIn, setTokenIn] = useState<TokenInfo>(NATIVE_ETH);
  const [tokenOut, setTokenOut] = useState<TokenInfo>(
    DEFAULT_TOKENS.find((t) => !t.isNative) ?? DEFAULT_TOKENS[1]
  );
  const [amountStr, setAmountStr] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [showSettings, setShowSettings] = useState(false);

  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteErr, setQuoteErr] = useState("");

  const [txState, setTxState] = useState<TxState>("idle");
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null);
  const [txErr, setTxErr] = useState("");

  const amountIn = useMemo(
    () => parseAmount(amountStr, tokenIn.decimals),
    [amountStr, tokenIn.decimals]
  );

  const nativeBal = useBalance({ address, query: { enabled: !!address } });
  const erc20Bal = useReadContract({
    address: tokenIn.isNative ? undefined : (tokenIn.address as `0x${string}`),
    abi: viemErc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address && !tokenIn.isNative },
  });
  const balance: bigint | undefined = tokenIn.isNative
    ? nativeBal.data?.value
    : (erc20Bal.data as bigint | undefined);

  const allowance = useReadContract({
    address: tokenIn.isNative ? undefined : (tokenIn.address as `0x${string}`),
    abi: viemErc20Abi,
    functionName: "allowance",
    args: address ? [address, ROUTER] : undefined,
    query: { enabled: !!address && !tokenIn.isNative && DEPLOYED },
  });
  const needsApproval =
    !tokenIn.isNative &&
    amountIn !== null &&
    (allowance.data === undefined || (allowance.data as bigint) < amountIn);

  useEffect(() => {
    setQuote(null);
    setQuoteErr("");
    if (!client || !DEPLOYED || amountIn === null) return;
    let stale = false;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const q = await bestQuoteExactIn(
          client,
          pathAddress(tokenIn),
          pathAddress(tokenOut),
          amountIn
        );
        if (stale) return;
        if (!q)
          setQuoteErr(
            "No route with liquidity for this pair yet. Seed a pool first."
          );
        setQuote(q);
      } catch (e: any) {
        if (!stale) setQuoteErr(e?.shortMessage || "Quote failed");
      } finally {
        if (!stale) setQuoting(false);
      }
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [client, amountIn, tokenIn, tokenOut]);

  const minOut = quote ? applySlippage(quote.amountOut, slippageBps) : null;

  function flip() {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setAmountStr("");
    setTxState("idle");
  }

  async function doApprove() {
    if (!address || tokenIn.isNative) return;
    setTxErr("");
    setTxState("approving");
    try {
      const hash = await writeContractAsync({
        address: tokenIn.address as `0x${string}`,
        abi: viemErc20Abi,
        functionName: "approve",
        args: [ROUTER, maxUint256],
      });
      await client!.waitForTransactionReceipt({ hash });
      await allowance.refetch();
      setTxState("idle");
    } catch (e: any) {
      setTxErr(e?.shortMessage || "Approval failed");
      setTxState("error");
    }
  }

  async function doSwap() {
    if (!address || !quote || amountIn === null || minOut === null) return;
    setTxErr("");
    setTxHash(null);
    setTxState("swapping");
    const deadline = deadlineFromNow(20);
    try {
      let hash: `0x${string}`;
      if (tokenIn.isNative) {
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "swapExactETHForTokens",
          args: [minOut, quote.path, address, deadline, quote.venueId],
          value: amountIn,
        });
      } else if (tokenOut.isNative) {
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "swapExactTokensForETH",
          args: [amountIn, minOut, quote.path, address, deadline, quote.venueId],
        });
      } else {
        hash = await writeContractAsync({
          address: ROUTER,
          abi: routerAbi,
          functionName: "swapExactTokensForTokens",
          args: [amountIn, minOut, quote.path, address, deadline, quote.venueId],
        });
      }
      setTxHash(hash);
      await client!.waitForTransactionReceipt({ hash });
      setTxState("done");
      setAmountStr("");
      nativeBal.refetch();
      erc20Bal.refetch();
    } catch (e: any) {
      setTxErr(e?.shortMessage || "Swap failed");
      setTxState("error");
    }
  }

  const insufficient =
    balance !== undefined && amountIn !== null && amountIn > balance;
  const busy = txState === "approving" || txState === "swapping";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {!DEPLOYED && (
        <div className="notice warn">
          Contracts not wired yet — deploy with{" "}
          <span className="kbd">forge script</span> and set{" "}
          <span className="kbd">VITE_ROUTER_ADDRESS</span> in{" "}
          <span className="kbd">.env</span>.
        </div>
      )}

      <div
        className="panel"
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div className="panel-title" style={{ marginBottom: 0 }}>
            Place your order
          </div>
          <button
            className="btn-ghost btn"
            style={{ padding: "4px 10px", fontSize: 12 }}
            onClick={() => setShowSettings((s) => !s)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
            </svg>{" "}
            {(slippageBps / 100).toFixed(2)}%
          </button>
        </div>

        {showSettings && (
          <div
            className="amt-row"
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <span style={{ fontSize: 13, color: "var(--muted)" }}>
              Max slippage
            </span>
            {[10, 50, 100].map((bps) => (
              <button
                key={bps}
                className="btn-ghost btn"
                style={{
                  padding: "4px 10px",
                  fontSize: 12,
                  borderColor:
                    slippageBps === bps ? "var(--gold)" : undefined,
                  color: slippageBps === bps ? "var(--gold)" : undefined,
                }}
                onClick={() => setSlippageBps(bps)}
              >
                {(bps / 100).toFixed(1)}%
              </button>
            ))}
          </div>
        )}

        <div className="amt-row">
          <div className="amt-label">
            <span>You pay</span>
            <span
              className="amt-balance"
              onClick={() =>
                balance !== undefined &&
                setAmountStr(
                  (Number(balance) / 10 ** tokenIn.decimals).toString()
                )
              }
              title="Use full balance"
            >
              bal {fmt(balance, tokenIn.decimals, 5)}
            </span>
          </div>
          <div className="amt-main">
            <input
              className="amt-input"
              inputMode="decimal"
              placeholder="0.0"
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value.replace(/[^0-9.]/g, ""));
                setTxState("idle");
              }}
            />
            <TokenSelect
              value={tokenIn}
              exclude={tokenOut}
              onChange={(t) => {
                setTokenIn(t);
                setTxState("idle");
              }}
            />
          </div>
        </div>

        <button className="flip-btn" onClick={flip} title="Flip">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 3l-4 4 4 4" />
            <path d="M3 7h14" />
            <path d="M17 21l4-4-4-4" />
            <path d="M21 17H7" />
          </svg>
        </button>

        <div className="amt-row">
          <div className="amt-label">
            <span>You receive (est.)</span>
            <span />
          </div>
          <div className="amt-main">
            <input
              className="amt-input"
              readOnly
              placeholder="0.0"
              value={
                quote
                  ? fmt(quote.amountOut, tokenOut.decimals, 6)
                  : quoting
                  ? "..."
                  : ""
              }
            />
            <TokenSelect
              value={tokenOut}
              exclude={tokenIn}
              onChange={(t) => {
                setTokenOut(t);
                setTxState("idle");
              }}
            />
          </div>
        </div>

        {quoteErr && <div className="notice warn">{quoteErr}</div>}

        {!isConnected ? (
          <div className="notice">Connect a wallet to swap.</div>
        ) : insufficient ? (
          <button className="btn btn-block" disabled>
            Insufficient {tokenIn.symbol}
          </button>
        ) : needsApproval && quote ? (
          <button
            className="btn btn-block"
            disabled={busy}
            onClick={doApprove}
          >
            {txState === "approving" ? (
              <span className="spin">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 11-6.219-8.56" /></svg>
              </span>
            ) : null}
            {txState === "approving"
              ? " Approving..."
              : `Approve ${tokenIn.symbol} (one-time)`}
          </button>
        ) : (
          <button
            className="btn btn-block"
            disabled={!quote || busy || !DEPLOYED}
            onClick={doSwap}
          >
            {txState === "swapping" ? (
              <span className="spin">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 11-6.219-8.56" /></svg>
              </span>
            ) : null}
            {txState === "swapping" ? " Cooking..." : "Swap"}
          </button>
        )}

        {txErr && <div className="notice warn">{txErr}</div>}
        {txState === "done" && txHash && (
          <div className="notice ok">
            Order up!{" "}
            <a
              href={`${EXPLORER_URL}/tx/${txHash}`}
              target="_blank"
              rel="noreferrer"
            >
              View on Blockscout &#8599;
            </a>
          </div>
        )}
      </div>

      {quote && amountIn !== null && (
        <div className="receipt" aria-label="Order details">
          <div className="receipt-head">
            <div className="shop">STACODEX</div>
            <div className="sub">
              ORDER TICKET · ROBINHOOD CHAIN · #
              {Date.now().toString().slice(-6)}
            </div>
          </div>
          <div className="receipt-line">
            <span className="k">PAY</span>
            <span className="v">
              {fmt(quote.amountIn, tokenIn.decimals)} {tokenIn.symbol}
            </span>
          </div>
          <div className="receipt-line">
            <span className="k">HOUSE SALSA (0.25%)</span>
            <span className="v">
              -{fmt(quote.feeAmount, tokenIn.decimals)} {tokenIn.symbol}
            </span>
          </div>
          <div className="receipt-line">
            <span className="k">ROUTE</span>
            <span className="v">
              {quote.venueName}
              {quote.path.length > 2 ? " · via WETH" : ""}
            </span>
          </div>
          <div className="receipt-line">
            <span className="k">
              MIN RECEIVED ({(slippageBps / 100).toFixed(2)}% slip)
            </span>
            <span className="v">
              {fmt(minOut!, tokenOut.decimals)} {tokenOut.symbol}
            </span>
          </div>
          <div className="receipt-line receipt-total">
            <span className="k">EST. OUT</span>
            <span className="v">
              {fmt(quote.amountOut, tokenOut.decimals)} {tokenOut.symbol}
            </span>
          </div>
          <div className="receipt-stamp">
            — GRACIAS · COME AGAIN —
          </div>
        </div>
      )}
    </div>
  );
}
