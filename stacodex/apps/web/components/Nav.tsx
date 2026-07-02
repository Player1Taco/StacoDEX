"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount, useConnect, useDisconnect, useChainId, useSwitchChain } from "wagmi";
import { activeChain } from "@/lib/chains";
import { short } from "@/lib/format";

const LINKS = [
  { href: "/", label: "Swap" },
  { href: "/pool", label: "Pool" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/tokens", label: "Tokens" },
  { href: "/agents", label: "Agents" },
];

export function Nav() {
  const path = usePathname();
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const wrongChain = isConnected && chainId !== activeChain.id;

  return (
    <nav className="nav">
      <div className="nav-inner">
        <Link href="/" className="wordmark">
          <span aria-hidden>🌮</span>
          <span>
            <span className="staco">Staco</span>DEX
          </span>
        </Link>
        <div className="nav-links">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={path === l.href ? "active" : ""}>
              {l.label}
            </Link>
          ))}
        </div>
        <span className={`chain-pill ${isConnected && !wrongChain ? "" : "off"}`}>
          ● {activeChain.name}
        </span>
        {!isConnected ? (
          <button
            className="btn"
            style={{ padding: "9px 16px", fontSize: 14 }}
            disabled={isPending}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isPending ? "Connecting…" : "Connect"}
          </button>
        ) : wrongChain ? (
          <button
            className="btn btn-chili"
            style={{ padding: "9px 16px", fontSize: 14 }}
            onClick={() => switchChain({ chainId: activeChain.id })}
          >
            Switch chain
          </button>
        ) : (
          <button className="btn-ghost btn" onClick={() => disconnect()} title="Disconnect">
            {short(address!)}
          </button>
        )}
      </div>
    </nav>
  );
}
