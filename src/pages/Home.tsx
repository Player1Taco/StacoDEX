import { SwapCard } from "@/components/SwapCard";

export default function Home() {
  return (
    <div className="container-narrow" style={{ paddingBottom: 40 }}>
      <div className="hero">
        <h1>
          Stocks &amp; tacos,{" "}
          <span className="accent">served hot.</span>
        </h1>
        <p>
          The degen DEX on Robinhood Chain. Transparent 0.25% house fee, 100ms
          blocks, permissionless pools, and a first-class API for AI agents.
        </p>
      </div>
      <SwapCard />
    </div>
  );
}
