# StacoDEX — Mainnet Deployment Runbook

Target: **Robinhood Chain mainnet** · chain ID **4663** · RPC `https://rpc.mainnet.chain.robinhood.com` · explorer `https://robinhoodchain.blockscout.com`

Read the whole thing once before touching keys. Every command is copy-pasteable.

---

## 0. Pre-flight

- [ ] **Deployer wallet** = the fee collector: `0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5`. One EOA deploys, owns, and collects — verified funded on mainnet at ship time (~0.017 ETH; the full deploy costs ~0.0002 ETH at the chain's 0.02 gwei). No bridging needed.
- [ ] Foundry installed (`curl -L https://foundry.paradigm.xyz | bash && foundryup`).
- [ ] `forge test` passes locally (25/25) from `contracts/`.
- [ ] Understand the key concentration you're accepting at launch: the deployer EOA becomes router **owner** (venue registration, fee ≤ 1%, collector changes) *and* it's a publicly-known daily-use wallet. Deploying from it is fine — good provenance, everyone sees Player1Taco shipped it. Leaving ownership on it is not. Treat the two-step handoff to a cold key (§8) as a launch-week task, not a someday task: an attacker with the owner key can't touch pools or raise the fee past 1%, but they *can* redirect future fees and register a malicious venue that best-quotes its way into routing user swaps.

## 1. Configure

```bash
cd contracts
cp .env.example .env
# Edit .env — the only line you MUST fill is PRIVATE_KEY.
source .env
```

`.env.example` ships mainnet-prefilled:

| Var | Value | Notes |
|---|---|---|
| `RH_RPC_URL` | `https://rpc.mainnet.chain.robinhood.com` | |
| `FEE_COLLECTOR` | `0x896C20Da40c2A4df9B7C98B16a8D5A95129161a5` | Taco's EOA — receives the 25 bps |
| `WETH_ADDRESS` | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | canonical Robinhood Chain WETH |
| `FEE_BPS` | `25` | hard cap 100 enforced in code |
| `USDG_ADDRESS` | *(blank)* | Robinhood hasn't published mainnet USDG yet — leave blank; optional probe-pair creation only |
| `UNIV2_*` | *(blank)* | Uniswap's Robinhood addresses unpublished at launch — register later, §4 |

## 2. Deploy

```bash
forge script script/Deploy.s.sol:Deploy \
  --rpc-url $RH_RPC_URL \
  --broadcast \
  -vvvv
```

What the script does, in order:
1. Deploys `StacoFactory` (deployer = `feeToSetter`).
2. Reads `factory.pairCodeHash()` **live on-chain** — the CREATE2 init-code hash is never hardcoded, so compiler-settings drift can't poison `pairFor`.
3. Deploys `StacoRouter(factory, initCodeHash, WETH, FEE_COLLECTOR, FEE_BPS)`.
4. If `USDG_ADDRESS` is set: creates the WETH/USDG pair as a smoke test.
5. If `UNIV2_*` vars are set: registers Uniswap as venue 1 with an on-chain probe.
6. Writes `deployments/4663.json` — addresses, init hash, **L2 deploy block** (via ArbSys, since `block.number` on Orbit chains is an L1 estimate). The web app and indexer read this file's values.

**If the RPC hiccups mid-broadcast:** re-run with `--resume` — Foundry replays only unbroadcast transactions.

## 3. Verify on Blockscout

Blockscout verification (not Etherscan flags):

```bash
source .env
FACTORY=$(python3 -c "import json;print(json.load(open('deployments/4663.json'))['stacoFactory'])")
ROUTER=$(python3 -c "import json;print(json.load(open('deployments/4663.json'))['stacoRouter'])")
INIT_HASH=$(python3 -c "import json;print(json.load(open('deployments/4663.json'))['pairInitCodeHash'])")

# Factory (solc 0.5.16; constructor arg: feeToSetter = deployer address)
forge verify-contract $FACTORY src/StacoFactory.sol:StacoFactory \
  --verifier blockscout \
  --verifier-url https://robinhoodchain.blockscout.com/api/ \
  --constructor-args $(cast abi-encode "constructor(address)" <DEPLOYER_ADDRESS>)

# Router (solc 0.8.26, via-IR)
forge verify-contract $ROUTER src/StacoRouter.sol:StacoRouter \
  --verifier blockscout \
  --verifier-url https://robinhoodchain.blockscout.com/api/ \
  --constructor-args $(cast abi-encode \
    "constructor(address,bytes32,address,address,uint16)" \
    $FACTORY $INIT_HASH $WETH_ADDRESS $FEE_COLLECTOR 25)
```

Pairs verify themselves once the first one is created (same bytecode, Blockscout auto-matches similar contracts; if not, `forge verify-contract <PAIR> src/StacoPair.sol:StacoPair` with no constructor args).

## 4. Register Uniswap as venue 1 (when its addresses publish)

Uniswap is Robinhood Chain's day-one AMM partner but hadn't published contract addresses at the time this repo shipped. When they do:

**Find the V2 factory + init hash.** Check Uniswap's official deployments page for chain 4663, or read the Universal Router's constructor args on Blockscout (it embeds the V2 factory and `pairInitCodeHash`). Canonical UniV2 init hash — verify, don't assume: `0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f`.

**Register with the on-chain probe.** `setVenue` requires a live pair on the target factory so the router can verify the init hash computes the same CREATE2 address the factory reports:

```bash
# tokenA/tokenB = any pair that EXISTS on that Uniswap deployment (e.g. WETH/USDG)
cast send $ROUTER \
  "setVenue(uint16,address,bytes32,address,address)" \
  1 <UNI_V2_FACTORY> <UNI_INIT_HASH> <TOKEN_A> <TOKEN_B> \
  --rpc-url $RH_RPC_URL --private-key $PRIVATE_KEY
```

If the pair doesn't exist on that factory the transaction reverts (`StacoRouter: PROBE_PAIR_MISSING`); if the hash is wrong it reverts (`StacoRouter: INIT_CODE_HASH_MISMATCH`) — it cannot half-register a bad venue. The UI and API pick up venue 1 automatically on their next quote (they probe `venues(1..3)` live).

## 5. Wire the web app

```bash
cd ../apps/web
cp .env.example .env.local
# paste from contracts/deployments/4663.json:
#   NEXT_PUBLIC_ROUTER_ADDRESS=...
#   NEXT_PUBLIC_FACTORY_ADDRESS=...
#   NEXT_PUBLIC_SITE_URL=https://<your domain>
npm install && npm run build && npm run start   # or deploy to Vercel etc.
```

## 6. Seed liquidity

First pool sets the price — do it yourself before announcing, at a sane ratio:

- UI: `/pool` → pick pair → add. Or:

```bash
# example: 1 WETH + matching token, via router (approve token first)
cast send $ROUTER \
  "addLiquidityETH(address,uint256,uint256,uint256,address,uint256)" \
  <TOKEN> <TOKEN_AMOUNT> 0 0 <YOUR_ADDRESS> $(( $(date +%s) + 1200 )) \
  --value 1ether --rpc-url $RH_RPC_URL --private-key $PRIVATE_KEY
```

LP adds are fee-free and always hit venue 0.

## 7. Start the leaderboard indexer

```bash
cd ../ops/indexer && npm install
node index.mjs        # picks up contracts/deployments/4663.json automatically
# cron it: */10 * * * *  cd /path/to/stacodex/ops/indexer && node index.mjs
```

State is incremental (`state.json`); each run scans only new blocks. Robinhood Chain mints ~100 ms blocks (~860k/day), so keep the cron tight-ish and the default 5000-block chunk.

## 8. Post-launch checklist

- [ ] `GET /api/v1/quote?tokenIn=ETH&tokenOut=<WETH>&amountIn=100000000000000&recipient=<you>` returns a route + calldata.
- [ ] Swap 0.001 ETH through the UI; confirm the `SwapWithFee` event on Blockscout and the 25 bps landing at the collector.
- [ ] Leaderboard shows your wallet after the next indexer run.
- [ ] Transfer router ownership to cold storage (`transferOwnership` → `acceptOwnership`).
- [ ] Point the real domain at the app and set `NEXT_PUBLIC_SITE_URL` (fixes canonical URLs, sitemap, OG tags, llms.txt links).

## Ops notes & failure modes

- **Fee changes:** `cast send $ROUTER "setFeeBps(uint16)" <bps>` — reverts above 100. **Collector change:** `setFeeCollector(address)`.
- **Chain quirks:** FCFS ordering (no mempool auctions), sequencer performs sanctions screening at the RPC level, Cancun opcodes live, 96KB contract size limit (we're nowhere near), `block.number` = L1 estimate (contracts that need L2 height must use ArbSys `0x64` — the deploy script already does).
- **RPC rate limits:** the public RPC is fine for the UI; give the indexer its own endpoint if you see 429s, or raise `CHUNK` down.
- **Stuck tokens in the router** (someone transfers instead of swapping): `rescueToken(address,address,uint256)` / `rescueETH(address,uint256)` — owner-only, router balance only, cannot touch pools.
- **USDG:** when Robinhood publishes the mainnet address, set `NEXT_PUBLIC_USDG_ADDRESS` in the web env and it appears in the default list + tokenlist.json automatically. No redeploy.
