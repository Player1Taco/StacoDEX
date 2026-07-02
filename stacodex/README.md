# 🌮 StacoDEX

**Stocks & Tacos.** A Uniswap V2-style DEX for **Robinhood Chain mainnet** (chain ID 4663) with a multi-venue fee router, a swap leaderboard, and a first-class API for AI agents.

- **House fee:** 25 bps (0.25%) on the input token of every router swap → paid to `0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5`. Hard-capped at 100 bps in immutable code.
- **Pools:** permissionless, standard V2 xy=k, 30 bps to LPs. Adding/removing liquidity carries **no** house fee.
- **Venues:** venue 0 is StacoDEX's own factory; the owner can register external V2 forks (e.g. Uniswap's Robinhood Chain deployment, once its addresses are published) as venue 1+ through a **probe-verified** `setVenue` — the router recomputes a CREATE2 pair address from the candidate init-code hash and checks it against the factory before accepting. Swaps then route wherever the price is best.
- **No token.** The taco is a brand, not a coin. The leaderboard is cosmetic. Anything claiming a STACO token is a scam.
- **Agent-native:** `GET /api/v1/quote` returns a priced route *and* the unsigned transaction. Plus an MCP server, `llms.txt`, and an OpenAPI spec.

## Repo map

```
stacodex/
├── contracts/          Foundry project — the money layer
│   ├── src/            StacoFactory, StacoPair (=0.5.16 canonical V2 fork),
│   │                   StacoRouter (0.8.26, fee + multi-venue routing)
│   ├── test/           25 tests: fee accounting (incl. fuzz), venue probing,
│   │                   FOT tokens, exact-out gross math, ETH refunds, guards
│   ├── script/         Deploy.s.sol — deploys, wires, writes deployments/<chainId>.json
│   └── .env.example    mainnet-prefilled deploy config
├── apps/web/           Next.js 14 app — swap, pool, leaderboard, tokens,
│                       /agents, /api/v1/*, llms.txt, openapi.json, tokenlist.json
├── ops/indexer/        cron script: SwapWithFee logs → public/leaderboard.json
├── packages/mcp/       stdio MCP server: get_addresses / get_tokens /
│                       get_quote / build_swap_tx (unsigned calldata only)
└── DEPLOY.md           the mainnet runbook — read this before touching keys
```

## Quickstart

**Contracts** (needs [Foundry](https://book.getfoundry.sh/)):

```bash
cd contracts
forge build && forge test        # 25/25 should pass
cp .env.example .env             # fill PRIVATE_KEY, review the rest
# then follow DEPLOY.md
```

**Web app:**

```bash
cd apps/web
npm install
cp .env.example .env.local       # paste router/factory addresses after deploy
npm run dev                      # http://localhost:3000
```

Before contracts are deployed the UI runs in "kitchen's closed" mode: quotes 503 with a clear message, pages render, nothing breaks.

**Leaderboard indexer** (after deployment, on a cron — every 5–15 min is plenty):

```bash
cd ops/indexer && npm install
node index.mjs                   # reads contracts/deployments/4663.json automatically
```

**MCP server** (for Claude Desktop or any MCP client):

```bash
cd packages/mcp && npm install
STACODEX_ROUTER=0x... node server.mjs
```

## Architecture in one paragraph

`StacoRouter` is a periphery contract that takes the 25 bps fee from the input asset, then routes the net amount through whichever registered V2 venue quotes best (its own `StacoFactory` pools, or externally registered forks). It emits a rich `SwapWithFee` event — gross input, output, fee, venue — which is the sole data source for the leaderboard: no database, just chunked `eth_getLogs` into a flat JSON file. The core pair/factory are the canonical Uniswap V2 contracts (GPL-3.0) with renamed identifiers and a `pairCodeHash()` helper; boring on purpose, because boring is what you want holding LP funds.

## Token policy (why no Stock Tokens)

Robinhood Chain's tokenized equities implement **ERC-8056** `uiMultiplier()` corporate-action scaling. A split or dividend changes the multiplier and reprices raw balances discontinuously — which lets arbitrageurs drain constant-product pools at every corporate action. They belong on RFQ venues, so they're not on the default token list. Any ERC-20 is still importable by address; the UI shows a neutral unverified-token warning and the risk sits with the user.

## Deploying through Dappit

This repo is structured so [dappit.io](https://dappit.io) can take it straight to mainnet. Upload the zip and prompt along these lines:

> Deploy the Foundry project in `contracts/` to Robinhood Chain mainnet (chain ID 4663, RPC `https://rpc.mainnet.chain.robinhood.com`). Run `script/Deploy.s.sol:Deploy` with env: `FEE_COLLECTOR=0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5`, `WETH_ADDRESS=0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73`, `FEE_BPS=25`, and `PRIVATE_KEY` for the deployer — which is the same wallet as the fee collector (already funded on-chain). Then verify `StacoFactory` and `StacoRouter` on Blockscout (`--verifier blockscout --verifier-url https://robinhoodchain.blockscout.com/api/`) and report the addresses from `deployments/4663.json`.

Full manual runbook, verification commands, and the Uniswap venue-registration procedure: **[DEPLOY.md](./DEPLOY.md)**.

## Trust model

Immutable contracts, no proxy, no pause switch on pools. Owner powers are limited to: registering venues (probe-verified), setting the fee ≤ 1%, changing the fee collector, and rescuing tokens stuck in the *router itself* (never pool funds). The fee collector is a plain EOA — every fee payment is publicly visible on Blockscout. The API and MCP server return **unsigned calldata only**; keys never touch this codebase.

## License

GPL-3.0 — see [LICENSE](./LICENSE). The core AMM descends from Uniswap V2 (GPL-3.0); derivatives stay GPL.

---

*Not affiliated with Robinhood Markets, Inc. Trading involves risk, including total loss. Contracts are unaudited unless stated otherwise. Nothing here is investment advice.*
