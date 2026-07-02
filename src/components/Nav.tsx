import { Link, useLocation } from "react-router-dom";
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
  const { pathname } = useLocation();
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const wrongChain = isConnected && chainId !== activeChain.id;

  return (
    <nav className="nav">
      <div className="nav-inner">
        <Link to="/" className="wordmark">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="14" r="13" stroke="var(--gold)" strokeWidth="2" />
            <path
              d="M7 17 C7 17 9 10 14 10 C19 10 21 17 21 17"
              stroke="var(--gold)"
              strokeWidth="2"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="11" cy="14" r="1.2" fill="var(--chili)" />
            <circle cx="14" cy="12.5" r="1" fill="var(--lime)" />
            <circle cx="17" cy="14" r="1.2" fill="var(--gold-hot)" />
          </svg>
          <span>
            <span className="staco">Staco</span>DEX
          </span>
        </Link>

        <div className="nav-links">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              to={l.href}
              className={pathname === l.href ? "active" : ""}
            >
              {l.label}
            </Link>
          ))}
        </div>

        <span className={`chain-pill ${isConnected && !wrongChain ? "" : "off"}`}>
          <span style={{ marginRight: 4 }}>●</span>
          {activeChain.name}
        </span>

        {!isConnected ? (
          <button
            className="btn"
            style={{ padding: "9px 16px", fontSize: 14 }}
            disabled={isPending}
            onClick={() => connect({ connector: connectors[0] })}
          >
            {isPending ? "Connecting..." : "Connect"}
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
          <button
            className="btn-ghost btn"
            onClick={() => disconnect()}
            title="Disconnect"
          >
            {short(address!)}
          </button>
        )}
      </div>
    </nav>
  );
}
