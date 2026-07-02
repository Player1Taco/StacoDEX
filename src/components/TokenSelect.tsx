import { useState } from "react";
import { isAddress } from "viem";
import { usePublicClient } from "wagmi";
import { erc20Abi } from "@/lib/abis";
import {
  TokenInfo,
  allTokens,
  saveImportedToken,
  sameToken,
} from "@/lib/tokens";
import { short } from "@/lib/format";
import { EXPLORER_URL } from "@/lib/addresses";

export function TokenSelect({
  value,
  onChange,
  exclude,
}: {
  value: TokenInfo;
  onChange: (t: TokenInfo) => void;
  exclude?: TokenInfo;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<TokenInfo | null>(null);
  const [error, setError] = useState("");
  const client = usePublicClient();

  const tokens = allTokens().filter(
    (t) =>
      (!exclude || !sameToken(t, exclude)) &&
      (t.symbol.toLowerCase().includes(query.toLowerCase()) ||
        t.name.toLowerCase().includes(query.toLowerCase()) ||
        t.address.toLowerCase() === query.toLowerCase())
  );

  async function tryImport() {
    setError("");
    if (!isAddress(query)) return;
    if (!client) return;
    setImporting(true);
    try {
      const addr = query as `0x${string}`;
      const [symbol, name, decimals] = await Promise.all([
        client.readContract({ address: addr, abi: erc20Abi, functionName: "symbol" }),
        client.readContract({ address: addr, abi: erc20Abi, functionName: "name" }),
        client.readContract({ address: addr, abi: erc20Abi, functionName: "decimals" }),
      ]);
      setPendingImport({
        address: addr,
        symbol: symbol as string,
        name: name as string,
        decimals: Number(decimals),
        imported: true,
      });
    } catch {
      setError("Could not read that address as an ERC-20 on this chain.");
    } finally {
      setImporting(false);
    }
  }

  function confirmImport() {
    if (!pendingImport) return;
    saveImportedToken(pendingImport);
    onChange(pendingImport);
    setPendingImport(null);
    setOpen(false);
    setQuery("");
  }

  return (
    <>
      <button className="token-pill" onClick={() => setOpen(true)}>
        {value.symbol}{" "}
        <span style={{ color: "var(--faint)", fontSize: 12 }}>&#9662;</span>
      </button>

      {open && (
        <div
          className="modal-backdrop"
          onClick={() => { setOpen(false); setPendingImport(null); setQuery(""); }}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="panel-title">Select a token</div>
            <input
              className="field"
              placeholder="Search, or paste any token address"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPendingImport(null);
                setError("");
              }}
              autoFocus
            />
            <div style={{ marginTop: 10 }}>
              {tokens.map((t) => (
                <div
                  key={t.address}
                  className="token-row"
                  onClick={() => {
                    onChange(t);
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <div>
                    <div className="sym">
                      {t.symbol}{" "}
                      {t.imported && (
                        <span className="tag" style={{ marginLeft: 6 }}>
                          imported
                        </span>
                      )}
                    </div>
                    <div className="nm">{t.name}</div>
                  </div>
                  <div className="nm mono">
                    {t.isNative ? "native" : short(t.address)}
                  </div>
                </div>
              ))}

              {tokens.length === 0 && isAddress(query) && !pendingImport && (
                <button
                  className="btn btn-block"
                  style={{ marginTop: 8 }}
                  onClick={tryImport}
                  disabled={importing}
                >
                  {importing ? "Reading token..." : "Import token by address"}
                </button>
              )}
              {tokens.length === 0 && !isAddress(query) && (
                <div
                  className="nm"
                  style={{ padding: "12px 4px", color: "var(--faint)" }}
                >
                  No match. Paste a full token address to import any ERC-20.
                </div>
              )}
              {error && (
                <div className="notice warn" style={{ marginTop: 8 }}>
                  {error}
                </div>
              )}

              {pendingImport && (
                <div style={{ marginTop: 10 }}>
                  <div className="notice warn">
                    <b>Unverified token.</b> Anyone can deploy a token with any name or
                    symbol, including fakes of legitimate projects. StacoDEX does not
                    review, endorse, or vouch for imported tokens. Verify the contract
                    yourself on{" "}
                    <a
                      href={`${EXPLORER_URL}/address/${pendingImport.address}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Blockscout
                    </a>{" "}
                    before trading.
                  </div>
                  <div
                    className="receipt-line"
                    style={{ marginTop: 10, color: "var(--text)" }}
                  >
                    <span className="mono">
                      {pendingImport.symbol} — {pendingImport.name}
                    </span>
                    <span className="mono" style={{ color: "var(--faint)" }}>
                      {pendingImport.decimals} dec
                    </span>
                  </div>
                  <button
                    className="btn btn-chili btn-block"
                    style={{ marginTop: 10 }}
                    onClick={confirmImport}
                  >
                    I understand — import {pendingImport.symbol}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
